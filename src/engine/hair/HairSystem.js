// ============================================================================
// 软体毛发系统 · 渲染门面（双层绒面）
// ----------------------------------------------------------------------------
// 持有质点布局、风场与求解核心；每帧把求解出的发丝节点写入两层
// LineSegments 缓冲：UNDER 短密底绒（高不透明度、偏深饱和）填充轮廓，
// TIP 细长毛尖（低不透明度、偏奶白提亮）表现发梢层次。公共接口保持不变：
// group / setWind / update / dispose。质点见 particles.js，约束见
// constraints.js，风场见 wind.js，积分求解见 solver.js。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius, surfaceColor } from '../../planet/sphereSurface.js'
import {
  STRANDS, NODES, UNDER_STRANDS, TIP_STRANDS, LAYER_UNDER, HairParticles
} from './particles.js'
import { HairWind } from './wind.js'
import { HairSolverCore } from './solver.js'

export class HairSystem {
  constructor() {
    this.group = new THREE.Group()
    this.particles = new HairParticles()
    this.wind = new HairWind()
    this.solver = new HairSolverCore(this.particles, this.wind)
    this.time = 0
    this._acc = 0

    this.particles.seedSurface(surfaceRadius, surfaceColor)

    this._layers = [
      this._buildLayer(0, UNDER_STRANDS, LAYER_UNDER),
      this._buildLayer(UNDER_STRANDS, TIP_STRANDS, 1)
    ]

    // 底绒为静态毛毯层：初始位置写入一次后不再逐帧更新
    for (const layer of this._layers) this._writePositions(layer)
  }

  /** 构建某一层的 LineSegments 几何体与材质 */
  _buildLayer(start, count, layer) {
    const segs = count * (NODES - 1)
    const posArr = new Float32Array(segs * 2 * 3)
    const colArr = new Float32Array(segs * 2 * 3)

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3))

    const isUnder = layer === LAYER_UNDER
    const material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: isUnder ? 0.92 : 0.58,
      depthWrite: false
    })

    const lines = new THREE.LineSegments(geometry, material)
    lines.frustumCulled = false
    this.group.add(lines)

    this._fillColors(colArr, start, count, isUnder)
    return { start, count, lines, geometry, material, isUnder }
  }

  setWind(x, y, z) {
    this.wind.setBase(x, y, z)
  }

  update(dt) {
    this.time += dt
    // 只求解并写回毛尖层（30Hz 步进，降低每帧开销）；底绒静态
    this._acc += dt
    if (this._acc >= 1 / 30) {
      this.solver.step(this._acc, this.time, UNDER_STRANDS, STRANDS)
      this._acc = 0
      for (const layer of this._layers) {
        if (!layer.isUnder) this._writePositions(layer)
      }
    }
  }

  /**
   * 根 → 中 → 尖渐变：底绒偏深饱和，毛尖向奶白/浅黄提亮。
   * 颜色按层在初始化时一次性写入（不随帧变化）。
   */
  _fillColors(colArr, start, count, isUnder) {
    const baseC = new THREE.Color()
    const white = new THREE.Color(0xfff8f0)
    const deep = new THREE.Color(0x5fc74e)

    for (let k = 0; k < count; k++) {
      const i = start + k
      const ro = i * 3
      baseC.setRGB(
        this.particles.baseCol[ro],
        this.particles.baseCol[ro + 1],
        this.particles.baseCol[ro + 2]
      )

      for (let j = 0; j < NODES - 1; j++) {
        const v = (k * (NODES - 1) + j) * 6
        const f0 = j / (NODES - 1)
        const f1 = (j + 1) / (NODES - 1)

        let c0, c1
        if (isUnder) {
          // 底绒（毛毯层）：根部略压深、发梢轻提，保留地形色
          c0 = baseC.clone().lerp(deep, (1 - f0) * 0.20).lerp(white, 0.04 + 0.08 * f0)
          c1 = baseC.clone().lerp(deep, (1 - f1) * 0.20).lerp(white, 0.04 + 0.08 * f1)
        } else {
          // 毛尖（蒲公英绒毛层）：向奶白过渡更明显，发梢带暖白高光
          c0 = baseC.clone().lerp(white, 0.20 + 0.34 * f0).offsetHSL(0, -0.02 * f0, 0.05 * f0)
          c1 = baseC.clone().lerp(white, 0.20 + 0.34 * f1).offsetHSL(0, -0.02 * f1, 0.05 * f1)
        }

        colArr[v] = c0.r; colArr[v + 1] = c0.g; colArr[v + 2] = c0.b
        colArr[v + 3] = c1.r; colArr[v + 4] = c1.g; colArr[v + 5] = c1.b
      }
    }
  }

  _writePositions(layer) {
    const out = layer.geometry.attributes.position.array
    const pos = this.particles.pos
    let v = 0
    for (let k = 0; k < layer.count; k++) {
      const i = layer.start + k
      for (let j = 0; j < NODES - 1; j++) {
        const a = (i * NODES + j) * 3
        const b = (i * NODES + j + 1) * 3
        out[v++] = pos[a]; out[v++] = pos[a + 1]; out[v++] = pos[a + 2]
        out[v++] = pos[b]; out[v++] = pos[b + 1]; out[v++] = pos[b + 2]
      }
    }
    layer.geometry.attributes.position.needsUpdate = true
  }

  dispose() {
    for (const layer of this._layers) {
      layer.geometry.dispose()
      layer.material.dispose()
    }
  }
}
