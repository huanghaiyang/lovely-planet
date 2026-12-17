// ============================================================================
// 风场：可见风轨迹 + 毛发受风采样
// ----------------------------------------------------------------------------
// 若干条风带（streak）随机在星球表面游走：各自沿球面切向运动，航向由低频
// 正弦扰动转向，寿命结束后随机重生。每条风带保留一段拖尾点，用带 alpha
// 渐变的 LineSegments 绘制成可见的风的轨迹。
// sample(dir, time, out) 返回某球面方向处的风速向量：全局微风 + 附近风带
// 的指数衰减影响，供毛发簇级求解读取。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius } from '../../planet/sphereSurface.js'

const STREAKS = 22
const TRAIL = 40          // 每条风带的拖尾采样点数
const SEG_PER_STREAK = TRAIL - 1
const SPREAD = 0.14       // 影响范围角宽
const TRAIL_HEIGHT = 0.17 // 略高于绒毛尖端

function randUnit() {
  const z = Math.random() * 2 - 1
  const a = Math.random() * Math.PI * 2
  const r = Math.sqrt(Math.max(0, 1 - z * z))
  return [r * Math.cos(a), r * Math.sin(a), z]
}

function tangentOf(n) {
  const up = [0, 1, 0]
  let t = [n[1] * up[2] - n[2] * up[1], n[2] * up[0] - n[0] * up[2], n[0] * up[1] - n[1] * up[0]]
  let l = Math.hypot(t[0], t[1], t[2])
  if (l < 1e-6) {
    t = [1, 0, 0]; l = 1
  }
  t[0] /= l; t[1] /= l; t[2] /= l
  // 随机切向方向
  const n2 = [
    n[1] * t[2] - n[2] * t[1],
    n[2] * t[0] - n[0] * t[2],
    n[0] * t[1] - n[1] * t[0]
  ]
  const a = Math.random() * Math.PI * 2
  const c = Math.cos(a), s = Math.sin(a)
  return [
    t[0] * c + n2[0] * s,
    t[1] * c + n2[1] * s,
    t[2] * c + n2[2] * s
  ]
}

export class WindField {
  constructor() {
    this.streaks = []
    for (let i = 0; i < STREAKS; i++) {
      const s = {
        dir: [0, 1, 0],
        heading: [1, 0, 0],
        trail: new Float32Array(TRAIL * 3),
        speed: 0.5,
        age: 0,
        life: 4,
        phase: 0
      }
      this._respawn(s, true)
      this.streaks.push(s)
    }

    // 渲染几何：每条风带 SEG_PER_STREAK 段，每段两个顶点
    const vertCount = STREAKS * SEG_PER_STREAK * 2
    this._pos = new Float32Array(vertCount * 3)
    this._col = new Float32Array(vertCount * 4)

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this._pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(this._col, 4))
    this._geo = geo

    // 预填渐隐颜色（头部亮、尾部透明），颜色只与拖尾序号有关
    let c = 0
    for (let i = 0; i < STREAKS; i++) {
      for (let k = 0; k < SEG_PER_STREAK; k++) {
        const f0 = 1 - k / SEG_PER_STREAK
        const f1 = 1 - (k + 1) / SEG_PER_STREAK
        const a0 = Math.pow(f0, 1.4) * 0.75
        const a1 = Math.pow(f1, 1.4) * 0.75
        // 顶点 A
        this._col[c++] = 1.0; this._col[c++] = 0.99; this._col[c++] = 0.94; this._col[c++] = a0
        // 顶点 B
        this._col[c++] = 1.0; this._col[c++] = 0.99; this._col[c++] = 0.94; this._col[c++] = a1
      }
    }

    this._mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending
    })
    this._lines = new THREE.LineSegments(geo, this._mat)
    this._lines.frustumCulled = false

    this.group = new THREE.Group()
    this.group.add(this._lines)

    this._writeGeometry()
  }

  _respawn(s, silent = false) {
    s.dir = randUnit()
    s.heading = tangentOf(s.dir)
    s.speed = 0.75 + Math.random() * 0.55
    s.age = silent ? Math.random() * 4 : 0
    s.life = 3.5 + Math.random() * 3.5
    s.phase = Math.random() * Math.PI * 2
    const p = this._surfacePoint(s.dir)
    for (let k = 0; k < TRAIL; k++) {
      s.trail[k * 3] = p[0]
      s.trail[k * 3 + 1] = p[1]
      s.trail[k * 3 + 2] = p[2]
    }
  }

  _surfacePoint(dir) {
    const r = surfaceRadius(dir) + TRAIL_HEIGHT
    return [dir[0] * r, dir[1] * r, dir[2] * r]
  }

  update(dt, time) {
    const h = Math.min(dt, 0.05)
    for (const s of this.streaks) {
      s.age += h
      if (s.age > s.life) {
        this._respawn(s)
        continue
      }

      // 航向随机转向：两组低频正弦叠加，形成自然蜿蜒轨迹
      const turn = Math.sin(time * 1.35 + s.phase) * 1.15
        + Math.sin(time * 2.9 + s.phase * 2.3) * 0.55
      const a = turn * h
      const ca = Math.cos(a), sa = Math.sin(a)
      // 绕法线 dir 旋转 heading：h' = h*cos + (dir×h)*sin
      const cx = s.dir[1] * s.heading[2] - s.dir[2] * s.heading[1]
      const cy = s.dir[2] * s.heading[0] - s.dir[0] * s.heading[2]
      const cz = s.dir[0] * s.heading[1] - s.dir[1] * s.heading[0]
      let hx = s.heading[0] * ca + cx * sa
      let hy = s.heading[1] * ca + cy * sa
      let hz = s.heading[2] * ca + cz * sa
      // 重新正交化到切平面
      const hd = hx * s.dir[0] + hy * s.dir[1] + hz * s.dir[2]
      hx -= s.dir[0] * hd; hy -= s.dir[1] * hd; hz -= s.dir[2] * hd
      const hl = Math.hypot(hx, hy, hz) || 1
      s.heading[0] = hx / hl; s.heading[1] = hy / hl; s.heading[2] = hz / hl

      // 沿球面移动：角速度 = 线速度 / 半径
      const r = surfaceRadius(s.dir) + TRAIL_HEIGHT
      const step = (s.speed / r) * h
      let nx = s.dir[0] + s.heading[0] * step
      let ny = s.dir[1] + s.heading[1] * step
      let nz = s.dir[2] + s.heading[2] * step
      const nl = Math.hypot(nx, ny, nz) || 1
      s.dir[0] = nx / nl; s.dir[1] = ny / nl; s.dir[2] = nz / nl

      // 拖尾后移并写入新的头部位置
      const t = s.trail
      for (let k = TRAIL - 1; k > 0; k--) {
        t[k * 3] = t[(k - 1) * 3]
        t[k * 3 + 1] = t[(k - 1) * 3 + 1]
        t[k * 3 + 2] = t[(k - 1) * 3 + 2]
      }
      const p = this._surfacePoint(s.dir)
      t[0] = p[0]; t[1] = p[1]; t[2] = p[2]
    }
    this._writeGeometry()
  }

  _writeGeometry() {
    const pos = this._pos
    let v = 0
    for (const s of this.streaks) {
      const tr = s.trail
      for (let k = 0; k < SEG_PER_STREAK; k++) {
        const a = k * 3, b = (k + 1) * 3
        pos[v++] = tr[a]; pos[v++] = tr[a + 1]; pos[v++] = tr[a + 2]
        pos[v++] = tr[b]; pos[v++] = tr[b + 1]; pos[v++] = tr[b + 2]
      }
    }
    this._geo.attributes.position.needsUpdate = true
  }

  /**
   * 采样某球面方向的局部风速向量（局部球面坐标系），写入 out 复用数组。
   * @param {number[]} dir 单位方向
   * @param {number} time 全局时间
   * @param {number[]} out 输出向量
   */
  sample(dir, time, out) {
    // 缓慢旋转的全局微风
    let wx = Math.cos(time * 0.21) * 0.10
    let wy = Math.sin(time * 0.17 + 1.3) * 0.05
    let wz = Math.sin(time * 0.21) * 0.10

    for (const s of this.streaks) {
      const dot = dir[0] * s.dir[0] + dir[1] * s.dir[1] + dir[2] * s.dir[2]
      if (dot < 0.45) continue
      const infl = Math.exp((dot - 1) / SPREAD) * s.speed * 2.2
      wx += s.heading[0] * infl
      wy += s.heading[1] * infl
      wz += s.heading[2] * infl
    }
    out[0] = wx; out[1] = wy; out[2] = wz
  }

  dispose() {
    this._geo.dispose()
    this._mat.dispose()
  }
}