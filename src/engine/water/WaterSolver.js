// ============================================================================
// 水体求解器（浅水高度场 + 动量对流 + 坡度泡沫）
// ----------------------------------------------------------------------------
// 二维网格上求解简化浅水方程：
//   连续性  dh/dt = -∇·q
//   动量    dq/dt = g·∇h - μ·q        q = (hx, hy) 高度加权动量
// 有限差分更新高度与动量；网格面片贴合在星球某区域的切平面上。
// 渲染：顶点深度色（深青 → 浅蓝）、坡度高处泛白泡沫、边缘衰减避免硬边。
// 预留 SPH/自由表面接口扩展位；当前为高度场版本。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius } from '../../planet/sphereSurface.js'

const GRID = 48
const G = 1.4              // 重力（表面恢复力）
const DRAG = 0.55         // 动量阻尼
const CONT = 0.6          // 连续性耦合系数
const MAX_H = 0.05
const DEEP = new THREE.Color(0x3f9fe0)
const SHALLOW = new THREE.Color(0x9fe6ff)
const FOAM = new THREE.Color(0xffffff)

export class WaterSolver {
  /**
   * @param {number[]} dir 水体所在球面方向（单位向量）
   * @param {number} size 面片边长
   */
  constructor(dir, size = 1.4) {
    this.dir = new THREE.Vector3(...dir).normalize()
    this.size = size
    this.n = GRID
    this.dx = size / GRID

    const cells = GRID * GRID
    this.height = new Float32Array(cells)
    this.momX = new Float32Array(cells)
    this.momY = new Float32Array(cells)
    this.sources = []
    this._rippleTimer = 0
    this.time = 0

    // 初始一处涟漪 + 几个持续的轻柔波源
    this._drop(GRID / 2, GRID / 2, 0.04)
    this.sources.push({ x: GRID * 0.3, y: GRID * 0.4, amp: 0.012, freq: 1.1, phase: 0 })
    this.sources.push({ x: GRID * 0.7, y: GRID * 0.6, amp: 0.010, freq: 0.9, phase: 1.7 })

    const geo = new THREE.PlaneGeometry(size, size, GRID - 1, GRID - 1)
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.15,
      metalness: 0,
      transparent: true,
      opacity: 0.78,
      clearcoat: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.receiveShadow = true

    // 贴到球面切平面
    const r = surfaceRadius(this.dir.toArray()) + 0.02
    this.mesh.position.copy(this.dir.clone().multiplyScalar(r))
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.dir)

    this.group = new THREE.Group()
    this.group.add(this.mesh)
  }

  _idx(x, y) { return y * GRID + x }

  _drop(x, y, amplitude) {
    const cx = Math.min(GRID - 1, Math.max(0, Math.round(x)))
    const cy = Math.min(GRID - 1, Math.max(0, Math.round(y)))
    // 小高斯包络，涟漪更自然
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const xx = cx + dx, yy = cy + dy
        if (xx < 0 || yy < 0 || xx >= GRID || yy >= GRID) continue
        const w = Math.exp(-(dx * dx + dy * dy) / 2.2)
        this.height[this._idx(xx, yy)] += amplitude * w
      }
    }
  }

  step(dt) {
    const h = this.height, mx = this.momX, my = this.momY
    const hN = h.slice()
    const mxN = mx.slice()
    const myN = my.slice()

    for (let y = 1; y < GRID - 1; y++) {
      for (let x = 1; x < GRID - 1; x++) {
        const i = this._idx(x, y)
        // 动量：表面坡度驱动 + 阻尼
        const dhdx = (h[this._idx(x + 1, y)] - h[this._idx(x - 1, y)]) / (2 * this.dx)
        const dhdy = (h[this._idx(x, y + 1)] - h[this._idx(x, y - 1)]) / (2 * this.dx)
        mxN[i] += (G * (-dhdx) - DRAG * mx[i]) * dt
        myN[i] += (G * (-dhdy) - DRAG * my[i]) * dt
        // 连续性：高度随动量散度变化
        const div = (mxN[this._idx(x + 1, y)] - mxN[this._idx(x - 1, y)] +
                     myN[this._idx(x, y + 1)] - myN[this._idx(x, y - 1)]) / (2 * this.dx)
        hN[i] -= CONT * div * dt
        if (hN[i] > MAX_H) hN[i] = MAX_H
        if (hN[i] < -MAX_H) hN[i] = -MAX_H
      }
    }
    this.height = hN
    this.momX = mxN
    this.momY = myN
  }

  update(dt, t) {
    this.time += dt
    this.step(dt)

    // 持续波源的轻微起伏
    for (const s of this.sources) {
      const w = Math.sin(this.time * s.freq * Math.PI * 2 + s.phase) * s.amp * 0.5
      this._drop(s.x, s.y, w * dt * 2)
    }

    // 周期随机落滴，维持水面波动
    this._rippleTimer += dt
    if (this._rippleTimer > 2.0) {
      this._rippleTimer = 0
      this._drop(5 + Math.random() * (GRID - 10), 5 + Math.random() * (GRID - 10), 0.035)
    }

    const pos = this.mesh.geometry.attributes.position
    const col = this.mesh.geometry.attributes.color
    if (!col) {
      this.mesh.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3))
    }
    const colorAttr = this.mesh.geometry.attributes.color
    const c = new THREE.Color()

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = this._idx(x, y)
        const h = this.height[i]
        pos.setZ(i, h)

        // 坡度用于泡沫与明暗
        const hx = this.height[this._idx(Math.min(GRID - 1, x + 1), y)] -
                   this.height[this._idx(Math.max(0, x - 1), y)]
        const hy = this.height[this._idx(x, Math.min(GRID - 1, y + 1))] -
                   this.height[this._idx(x, Math.max(0, y - 1))]
        const slope = Math.hypot(hx, hy)

        // 边缘衰减系数（0 边缘 → 1 中心）
        const ex = Math.min(x, GRID - 1 - x) / (GRID * 0.18)
        const ey = Math.min(y, GRID - 1 - y) / (GRID * 0.18)
        const edge = Math.min(1, ex, ey)

        const depth = THREE.MathUtils.clamp(0.5 + h / MAX_H * 0.5, 0, 1)
        c.copy(SHALLOW).lerp(DEEP, 1 - depth)
        const foam = THREE.MathUtils.clamp(slope * 6, 0, 0.7)
        c.lerp(FOAM, foam)
        c.multiplyScalar(0.85 + edge * 0.15)

        colorAttr.setXYZ(i, c.r, c.g, c.b)
      }
    }
    pos.needsUpdate = true
    colorAttr.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
