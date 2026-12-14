// ============================================================================
// 发丝毛发系统（多质点弹簧 + 相邻长度约束模型）
// ----------------------------------------------------------------------------
// 每根发丝为 NODES 个质点：发根固定在球面，其余质点受
//   · 形状记忆弹簧（拉回静止姿态）
//   · 指向球心的弱重力（保持贴伏）
//   · 阵风场（基础风 + 逐发丝噪声阵风，切向）
//   · 阻尼
// 驱动；随后做两轮相邻质点长度约束（保持发丝柔顺弯曲而不拉直），
// 并把可动质点钳制在绒面之上。渲染为逐段线段，根色取基底色、逐节提亮。
// 局部坐标系：随星球组一起自转，发丝跟随表面。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius, surfaceColor } from '../../planet/sphereSurface.js'

const STRANDS = 7000          // 发丝数量
const NODES = 5               // 根 / 2 / 3 / 4 / 尖
const DAMPING = 5.2
const STIFFNESS = 30.0
const GRAVITY = 1.4           // 沿法线向下的弱重力（保持贴伏）
const TILT = 0.32
const CONSTRAINT_ITER = 2     // 长度约束迭代次数
const SURFACE_GAP = 0.005

function fibonacciDir(i, n) {
  const phi = Math.acos(1 - 2 * (i + 0.5) / n)
  const theta = Math.PI * (1 + Math.sqrt(5)) * i
  return [
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    Math.sin(phi) * Math.sin(theta)
  ]
}

export class HairSystem {
  constructor() {
    this.group = new THREE.Group()
    this.count = STRANDS
    this.time = 0

    // 静态：法线、静止姿态节点、节长、逐发丝种子/长度/基色
    this.normal = new Float32Array(STRANDS * 3)
    this.rest = new Float32Array(STRANDS * NODES * 3)
    this.restLen = new Float32Array(STRANDS * (NODES - 1))
    this.seed = new Float32Array(STRANDS)
    this.baseCol = new Float32Array(STRANDS * 3)

    // 动态：位置 / 速度
    this.pos = new Float32Array(STRANDS * NODES * 3)
    this.vel = new Float32Array(STRANDS * NODES * 3)

    const segs = STRANDS * (NODES - 1)
    const posArr = new Float32Array(segs * 2 * 3)
    const colArr = new Float32Array(segs * 2 * 3)

    const up = new THREE.Vector3(0, 1, 0)
    const n = new THREE.Vector3()
    const t1 = new THREE.Vector3()
    const t2 = new THREE.Vector3()
    const dir = new THREE.Vector3()
    const c = new THREE.Color()

    for (let i = 0; i < STRANDS; i++) {
      const d = fibonacciDir(i, STRANDS)
      n.set(d[0] + (Math.random() - 0.5) * 0.06,
            d[1] + (Math.random() - 0.5) * 0.06,
            d[2] + (Math.random() - 0.5) * 0.06).normalize()

      const r = surfaceRadius(n.toArray())
      const ro = i * 3
      const rootR = r + 0.002
      this.normal[ro] = n.x; this.normal[ro + 1] = n.y; this.normal[ro + 2] = n.z
      this.seed[i] = Math.random() * Math.PI * 2

      t1.crossVectors(n, up)
      if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0); else t1.normalize()
      t2.crossVectors(n, t1)
      const rx = (Math.random() - 0.5) * 2
      const ry = (Math.random() - 0.5) * 2
      dir.copy(n).addScaledVector(t1, rx * TILT).addScaledVector(t2, ry * TILT).normalize()

      const len = 0.022 + Math.random() * 0.03
      const segLen = len / (NODES - 1)

      for (let j = 0; j < NODES; j++) {
        const o = (i * NODES + j) * 3
        const f = j / (NODES - 1)
        // 静止姿态：沿 dir 插值，中段略微向法线回弹，形成自然弧度
        const bend = 1 - f * 0.15
        this.rest[o] = n.x * rootR + dir.x * len * f * bend
        this.rest[o + 1] = n.y * rootR + dir.y * len * f * bend
        this.rest[o + 2] = n.z * rootR + dir.z * len * f * bend
        this.pos[o] = this.rest[o]
        this.pos[o + 1] = this.rest[o + 1]
        this.pos[o + 2] = this.rest[o + 2]
        if (j > 0) this.restLen[(i * (NODES - 1)) + j - 1] = segLen
      }

      const base = surfaceColor(n.toArray())
      this.baseCol[ro] = base[0]; this.baseCol[ro + 1] = base[1]; this.baseCol[ro + 2] = base[2]
      const baseC = c.setRGB(base[0], base[1], base[2]).clone()
      const white = new THREE.Color(0xffffff)

      // 逐节颜色：根 → 中 → 尖 逐级向奶白提亮、略降饱和，避免深色点刺感
      for (let j = 0; j < NODES - 1; j++) {
        const v = (i * (NODES - 1) + j) * 6
        const f0 = j / (NODES - 1)
        const f1 = (j + 1) / (NODES - 1)
        const c0 = baseC.clone().lerp(white, 0.10 + 0.16 * f0).offsetHSL(0, -0.02 * f0, 0.05 * f0)
        const c1 = baseC.clone().lerp(white, 0.10 + 0.16 * f1).offsetHSL(0, -0.02 * f1, 0.05 * f1)
        colArr[v] = c0.r; colArr[v + 1] = c0.g; colArr[v + 2] = c0.b
        colArr[v + 3] = c1.r; colArr[v + 4] = c1.g; colArr[v + 5] = c1.b
      }
    }

    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3))
    this.material = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false
    })
    this.lines = new THREE.LineSegments(this.geometry, this.material)
    this.lines.frustumCulled = false
    this.group.add(this.lines)

    this._wind = new THREE.Vector3()
  }

  setWind(x, y, z) { this._wind.set(x, y, z) }

  update(dt) {
    this.time += dt
    const h = Math.min(dt, 0.033)
    const pos = this.pos, vel = this.vel, rest = this.rest
    const { normal, restLen, seed } = this
    const t = this.time

    for (let i = 0; i < STRANDS; i++) {
      const n3 = i * 3
      const nx = normal[n3], ny = normal[n3 + 1], nz = normal[n3 + 2]
      const gust = 0.35 + Math.sin(t * 2.1 + seed[i]) * 0.25
      const wx = (this._wind.x + Math.sin(t * 1.7 + seed[i]) * 0.12) * gust
      const wy = (this._wind.y + Math.sin(t * 1.3 + seed[i] * 2) * 0.10) * gust
      const wz = (this._wind.z + Math.cos(t * 1.5 + seed[i]) * 0.12) * gust

      // 1) 半隐式欧拉：形状弹簧 + 重力 + 风 + 阻尼
      for (let j = 1; j < NODES; j++) {
        const o = (i * NODES + j) * 3
        // 形状记忆弹簧
        vel[o] += (rest[o] - pos[o]) * STIFFNESS * h
        vel[o + 1] += (rest[o + 1] - pos[o + 1]) * STIFFNESS * h
        vel[o + 2] += (rest[o + 2] - pos[o + 2]) * STIFFNESS * h
        // 弱重力：指向球心（-法线方向）
        vel[o] -= nx * GRAVITY * h
        vel[o + 1] -= ny * GRAVITY * h
        vel[o + 2] -= nz * GRAVITY * h
        // 阵风（越靠尖端受风越大）
        const tipBias = j / (NODES - 1)
        vel[o] += wx * tipBias * h
        vel[o + 1] += wy * tipBias * h
        vel[o + 2] += wz * tipBias * h
        // 阻尼
        const d = Math.max(0, 1 - DAMPING * h)
        vel[o] *= d; vel[o + 1] *= d; vel[o + 2] *= d
        // 积分
        pos[o] += vel[o] * h; pos[o + 1] += vel[o + 1] * h; pos[o + 2] += vel[o + 2] * h
      }

      // 2) 相邻长度约束（发根固定，向尖端递推；迭代两次柔顺）
      for (let k = 0; k < CONSTRAINT_ITER; k++) {
        for (let j = 1; j < NODES; j++) {
          const po = (i * NODES + j - 1) * 3
          const co = (i * NODES + j) * 3
          const dx = pos[co] - pos[po]
          const dy = pos[co + 1] - pos[po + 1]
          const dz = pos[co + 2] - pos[po + 2]
          const dist = Math.hypot(dx, dy, dz) || 1e-6
          const target = restLen[i * (NODES - 1) + j - 1]
          const diff = (dist - target) / dist
          // 父节点除发根外也分担一半位移
          const parentWeight = j === 1 ? 0 : 0.5
          const childWeight = 1 - parentWeight
          pos[po] += dx * diff * parentWeight
          pos[po + 1] += dy * diff * parentWeight
          pos[po + 2] += dz * diff * parentWeight
          pos[co] -= dx * diff * childWeight
          pos[co + 1] -= dy * diff * childWeight
          pos[co + 2] -= dz * diff * childWeight
        }
      }

      // 3) 可动质点贴在绒面之上
      for (let j = 1; j < NODES; j++) {
        const co = (i * NODES + j) * 3
        this._clampAboveSurface(pos, co)
      }
    }

    this._writeRenderBuffer()
    this.geometry.attributes.position.needsUpdate = true
  }

  _writeRenderBuffer() {
    const out = this.geometry.attributes.position.array
    let v = 0
    for (let i = 0; i < STRANDS; i++) {
      for (let j = 0; j < NODES - 1; j++) {
        const a = (i * NODES + j) * 3
        const b = (i * NODES + j + 1) * 3
        out[v++] = this.pos[a]; out[v++] = this.pos[a + 1]; out[v++] = this.pos[a + 2]
        out[v++] = this.pos[b]; out[v++] = this.pos[b + 1]; out[v++] = this.pos[b + 2]
      }
    }
  }

  _clampAboveSurface(p, o) {
    const x = p[o], y = p[o + 1], z = p[o + 2]
    const d = Math.hypot(x, y, z) || 1e-6
    const nx = x / d, ny = y / d, nz = z / d
    const minR = surfaceRadius([nx, ny, nz]) + SURFACE_GAP
    if (d < minR) {
      p[o] = nx * minR; p[o + 1] = ny * minR; p[o + 2] = nz * minR
    }
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}
