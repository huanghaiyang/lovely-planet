// ============================================================================
// 软体毛发系统 · 渲染门面（按簇解算 + 视觉剔除 + GPU 位移）
// ----------------------------------------------------------------------------
// 静态直线发丝一次性写入 LineSegments 缓冲；逐帧只做：
//   1) 簇级可见性剔除：把每簇方向/位置变换到世界空间，做视锥包围球测试
//      与球面地平线遮挡测试，被剔除的簇标记为不可见；
//   2) 簇级风动求解：对可见簇积分弹簧-阻尼偏移（solver.js）；
//   3) 把簇偏移 + 可见性写入一张 CLUSTERS×1 的浮点状态纹理；
// 顶点着色器按 aDisp（簇编号、摆幅×高度）取状态把发丝顶点平移，
// 不可见簇的顶点直接裁剪掉。公共接口：group / update / dispose。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius, surfaceColor, PALETTE } from '../../planet/sphereSurface.js'
import {
  CLUSTERS, STRANDS, NODES, UNDER_STRANDS, TIP_STRANDS, LAYER_UNDER, HairParticles
} from './particles.js'
import { HairSolverCore } from './solver.js'

// 簇状态纹理为 CLUSTERS×2：第 0 行 RGB=线性偏移、A=可见性；第 1 行 RGB=弯曲向量
const VERT = `
attribute vec4 aDisp;
uniform sampler2D uState;
uniform float uClusters;
varying vec3 vColor;
varying float vDepth;
void main() {
  vec2 stUv = vec2((aDisp.x + 0.5) / uClusters, 0.25);
  vec4 st = texture2D(uState, stUv);
  if (st.a < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColor = vec3(0.0);
    vDepth = 0.0;
    return;
  }
  vec4 stBend = texture2D(uState, vec2((aDisp.x + 0.5) / uClusters, 0.75));
  float sw = aDisp.y;
  float f = aDisp.z;
  // 直线静止姿态 + 线性偏移·f + 二次弯曲·f²（根固定、发梢位移最大）
  vec3 p = position + st.rgb * (sw * f) + stBend.rgb * (sw * f * f * aDisp.w);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vDepth = -mv.z;
  vColor = color;
  gl_Position = projectionMatrix * mv;
}
`

const FRAG = `
uniform float uOpacity;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vColor;
varying float vDepth;
void main() {
  float fogF = smoothstep(uFogNear, uFogFar, vDepth);
  vec3 c = mix(vColor, uFogColor, fogF);
  gl_FragColor = vec4(c, uOpacity * (1.0 - fogF * 0.5));
}
`

// 视锥剔除用的簇包围球半径：簇角半径×最大地形半径 + 最长毛尖 + 最大摆幅
const CLUSTER_BOUND_R = 0.95
// 滞回剔除参数：已可见的簇要明显转到背面/移出视锥才剔除（保留 0.14 余弦余量），
// 新进入的簇要明确面向相机/进入视锥（0.04 余量）才显示，避免星球边缘的簇在
// 边界来回切换导致边缘毛发忽隐忽现。
const CULL_KEEP_MARGIN = 0.14
const CULL_ENTER_MARGIN = 0.04
const CULL_KEEP_PAD = 0.18

export class HairSystem {
  /**
   * @param {{sample:(dir:number[], time:number, out:number[])=>void}} wind 风场采样器
   */
  constructor(wind) {
    this.group = new THREE.Group()
    this.particles = new HairParticles()
    this.wind = wind
    this.solver = new HairSolverCore(this.particles, wind)
    this.time = 0

    // 簇状态纹理：第 0 行 RGB=簇线性偏移、A=可见性；第 1 行 RGB=簇弯曲向量
    this._state = new Float32Array(CLUSTERS * 2 * 4)
    for (let c = 0; c < CLUSTERS; c++) {
      this._state[c * 4 + 3] = 1
      this._state[(CLUSTERS + c) * 4 + 3] = 1
    }
    this._stateTex = new THREE.DataTexture(this._state, CLUSTERS, 2, THREE.RGBAFormat, THREE.FloatType)
    this._stateTex.magFilter = THREE.NearestFilter
    this._stateTex.minFilter = THREE.NearestFilter
    this._stateTex.generateMipmaps = false
    this._stateTex.needsUpdate = true

    this._vis = new Uint8Array(CLUSTERS).fill(1)
    this._frustum = new THREE.Frustum()
    this._projScreen = new THREE.Matrix4()
    this._rot3 = new THREE.Matrix3()
    this._sphere = new THREE.Sphere()

    this.particles.seedSurface(surfaceRadius, surfaceColor)

    this._layers = [
      this._buildLayer(0, UNDER_STRANDS, LAYER_UNDER),
      this._buildLayer(UNDER_STRANDS, TIP_STRANDS, 1)
    ]

    // 静态姿态一次性写入缓冲，此后不再上传位置
    for (const layer of this._layers) {
      this._writeStaticPositions(layer)
      layer.geometry.attributes.position.needsUpdate = true
    }
  }

  /** 构建某一层的 LineSegments（静态位置 + 颜色 + aDisp 属性 + 自定义着色器） */
  _buildLayer(start, count, layer) {
    const segs = count * (NODES - 1)
    const verts = segs * 2
    const posArr = new Float32Array(verts * 3)
    const colArr = new Float32Array(verts * 3)
    const dispArr = new Float32Array(verts * 4)

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3))
    geometry.setAttribute('aDisp', new THREE.BufferAttribute(dispArr, 4))

    const isUnder = layer === LAYER_UNDER
    const material = new THREE.ShaderMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uState: { value: this._stateTex },
        uClusters: { value: CLUSTERS },
        uOpacity: { value: isUnder ? 0.92 : 0.58 },
        uFogColor: { value: new THREE.Color(PALETTE.sky) },
        uFogNear: { value: 14 },
        uFogFar: { value: 30 }
      },
      vertexShader: VERT,
      fragmentShader: FRAG
    })

    const lines = new THREE.LineSegments(geometry, material)
    lines.frustumCulled = false // 剔除已在簇级完成
    this.group.add(lines)

    this._fillAttributes(colArr, dispArr, start, count, isUnder)
    return { start, count, lines, geometry, material, isUnder }
  }

  update(dt, time, camera = null) {
    this.time += dt

    // 1) 视觉剔除：视锥 + 球面地平线
    if (camera) this._computeVisibility(camera)

    // 2) 簇级风动求解（仅可见簇）
    this.solver.step(dt, time, this._vis)

    // 3) 状态纹理写回：第 0 行线性偏移 + 可见性，第 1 行弯曲向量
    const st = this._state
    const off = this.solver.offset
    const bend = this.solver.bend
    const vis = this._vis
    for (let c = 0; c < CLUSTERS; c++) {
      const o = c * 3, s = c * 4, b = (CLUSTERS + c) * 4
      st[s] = off[o]; st[s + 1] = off[o + 1]; st[s + 2] = off[o + 2]
      st[s + 3] = vis[c] ? 1 : 0
      st[b] = bend[o]; st[b + 1] = bend[o + 1]; st[b + 2] = bend[o + 2]
    }
    this._stateTex.needsUpdate = true
  }

  _computeVisibility(camera) {
    camera.updateMatrixWorld()
    this.group.updateWorldMatrix(true, false)

    this._projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this._frustum.setFromProjectionMatrix(this._projScreen)
    this._rot3.setFromMatrix4(this.group.matrixWorld)

    const m = this._rot3.elements
    const camPos = camera.position
    const camDist = Math.hypot(camPos.x, camPos.y, camPos.z) || 1
    const cxw = camPos.x / camDist, cyw = camPos.y / camDist, czw = camPos.z / camDist

    const center = this.particles.center
    const clusterR = this.particles.clusterR
    const vis = this._vis
    const sph = this._sphere

    for (let c = 0; c < CLUSTERS; c++) {
      const o = c * 3
      const lx = center[o], ly = center[o + 1], lz = center[o + 2]
      // 局部方向旋转到世界空间（星球组只做旋转）
      const wx = m[0] * lx + m[3] * ly + m[6] * lz
      const wy = m[1] * lx + m[4] * ly + m[7] * lz
      const wz = m[2] * lx + m[5] * ly + m[8] * lz

      const wasVis = vis[c] === 1
      // 球面地平线：面向相机的球冠才可能可见（背面被星球基底遮挡）。
      // 带滞回：已可见簇用更宽松的保留阈值，避免边缘簇反复切换。
      const facing = wx * cxw + wy * cyw + wz * czw
      const horizon = clusterR[c] / camDist
      const bias = wasVis ? CULL_KEEP_MARGIN : CULL_ENTER_MARGIN
      if (facing < horizon - bias) { vis[c] = 0; continue }

      // 视锥包围球测试（已可见簇额外加宽包围球，形成进入/退出滞回带）
      const r = clusterR[c]
      sph.center.set(wx * r, wy * r, wz * r)
      sph.radius = CLUSTER_BOUND_R + (wasVis ? CULL_KEEP_PAD : 0)
      vis[c] = this._frustum.intersectsSphere(sph) ? 1 : 0
    }
  }

  /**
   * 根 → 尖渐变配色 + aDisp 属性（簇编号、摆幅系数×节点高度）。
   * 颜色按层在初始化时一次写入。
   */
  _fillAttributes(colArr, dispArr, start, count, isUnder) {
    const baseC = new THREE.Color()
    const white = new THREE.Color(0xfff8f0)
    const deep = new THREE.Color(0x5fc74e)
    const p = this.particles
    const totalVerts = count * (NODES - 1) * 2
    let cIdx = 0
    let dIdx = 0

    for (let k = 0; k < count; k++) {
      const i = start + k
      const ro = i * 3
      baseC.setRGB(p.baseCol[ro], p.baseCol[ro + 1], p.baseCol[ro + 2])
      const ci = p.clusterOf(i)
      const sw = p.sway[i]
      // 每根发丝的弯曲幅度抖动（0.25~1.0），让簇内弯曲程度有层次
      const jitter = 0.62 + 0.38 * Math.sin(p.seed[i] * 3.1 + i * 0.37)

      for (let j = 0; j < NODES - 1; j++) {
        const f0 = j / (NODES - 1)
        const f1 = (j + 1) / (NODES - 1)

        let c0, c1
        if (isUnder) {
          c0 = baseC.clone().lerp(deep, (1 - f0) * 0.20).lerp(white, 0.04 + 0.08 * f0)
          c1 = baseC.clone().lerp(deep, (1 - f1) * 0.20).lerp(white, 0.04 + 0.08 * f1)
        } else {
          c0 = baseC.clone().lerp(white, 0.20 + 0.34 * f0).offsetHSL(0, -0.02 * f0, 0.05 * f0)
          c1 = baseC.clone().lerp(white, 0.20 + 0.34 * f1).offsetHSL(0, -0.02 * f1, 0.05 * f1)
        }

        colArr[cIdx++] = c0.r; colArr[cIdx++] = c0.g; colArr[cIdx++] = c0.b
        colArr[cIdx++] = c1.r; colArr[cIdx++] = c1.g; colArr[cIdx++] = c1.b

        dispArr[dIdx++] = ci; dispArr[dIdx++] = sw; dispArr[dIdx++] = f0; dispArr[dIdx++] = jitter
        dispArr[dIdx++] = ci; dispArr[dIdx++] = sw; dispArr[dIdx++] = f1; dispArr[dIdx++] = jitter
      }
    }
    if (cIdx !== totalVerts * 3 || dIdx !== totalVerts * 4) {
      throw new Error('毛发属性填充长度不符')
    }
  }

  /** 把静止姿态写入某层的位置缓冲（仅初始化时调用一次） */
  _writeStaticPositions(layer) {
    const out = layer.geometry.attributes.position.array
    const rest = this.particles.rest
    let v = 0
    for (let k = 0; k < layer.count; k++) {
      const i = layer.start + k
      for (let j = 0; j < NODES - 1; j++) {
        const a = (i * NODES + j) * 3
        const b = (i * NODES + j + 1) * 3
        out[v++] = rest[a]; out[v++] = rest[a + 1]; out[v++] = rest[a + 2]
        out[v++] = rest[b]; out[v++] = rest[b + 1]; out[v++] = rest[b + 2]
      }
    }
  }

  dispose() {
    for (const layer of this._layers) {
      layer.geometry.dispose()
      layer.material.dispose()
    }
    this._stateTex.dispose()
  }
}