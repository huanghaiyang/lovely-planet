// ============================================================================
// 风场：2 片带贴图的风带（整体移动的风片）+ 毛发受风采样
// ----------------------------------------------------------------------------
// 每片风是一条完整连续的带状网格（Ribbon），沿蜿蜒路径贴着绒面漂浮：
//   - 路径由 PATH_POINTS 个球面方向点组成（头部在索引 0，尾部在末尾），
//     每帧头部沿切向随机转向推进，其余点依次后移，形成整片飘移的风带；
//   - 网格左右两缘构成连续面片，宽度沿路径正弦收尖，贴图是手绘风格的
//     丝缕风纹（Canvas 生成，头尾渐隐），uv 随时间滚动表现风在流动；
//   - 两片风带各自独立游走、随机重生，不是粒子拖尾。
// sample(dir, time, out) 沿两片风带路径采样局部风速（指数衰减）。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius } from '../../planet/sphereSurface.js'

const RIBBONS = 2
const PATH_POINTS = 800       // 每片风带的路径采样点数（拉长整片风）
const SAMPLE_STEP = 10        // 受风采样时沿路径每 10 个点取一个
const RIBBON_WIDTH = 0.72     // 风带最大宽度（世界单位）
const RIBBON_HEIGHT = 0.20    // 离绒面的悬浮高度
const TILE_U = 2              // 贴图沿路径方向的平铺次数（长条纹理沿风带流动方向拉伸）
const SPREAD = 0.15           // 受风影响角宽（略放宽，风过之处毛发可见摆动）

function randUnit() {
  const z = Math.random() * 2 - 1
  const a = Math.random() * Math.PI * 2
  const r = Math.sqrt(Math.max(0, 1 - z * z))
  return [r * Math.cos(a), r * Math.sin(a), z]
}

function randomTangent(n) {
  const up = [0, 1, 0]
  let t = [n[1] * up[2] - n[2] * up[1], n[2] * up[0] - n[0] * up[2], n[0] * up[1] - n[1] * up[0]]
  let l = Math.hypot(t[0], t[1], t[2])
  if (l < 1e-6) { t = [1, 0, 0]; l = 1 }
  t[0] /= l; t[1] /= l; t[2] /= l
  const t2 = [
    n[1] * t[2] - n[2] * t[1],
    n[2] * t[0] - n[0] * t[2],
    n[0] * t[1] - n[1] * t[0]
  ]
  const a = Math.random() * Math.PI * 2
  const c = Math.cos(a), s = Math.sin(a)
  return [t[0] * c + t2[0] * s, t[1] * c + t2[1] * s, t[2] * c + t2[2] * s]
}

/** 手绘丝缕风纹贴图：横向柔和气流纹理，上下边缘渐隐，水平可平铺 */
function makeWindCanvas() {
  if (typeof document === 'undefined') return null
  const W = 1024, H = 128
  const cv = document.createElement('canvas')
  cv.width = W; cv.height = H
  const ctx = cv.getContext('2d')
  ctx.clearRect(0, 0, W, H)

  // 一层柔和的丝带底光：密度减半（9 → 5 条），长波平缓无锯齿
  for (let i = 0; i < 5; i++) {
    const y0 = 26 + Math.random() * 76
    const amp = 4 + Math.random() * 8
    const phase = Math.random() * Math.PI * 2
    const thick = 12 + Math.random() * 18
    ctx.strokeStyle = `rgba(255,255,255,${(0.07 + Math.random() * 0.07).toFixed(3)})`
    ctx.lineWidth = thick
    ctx.lineCap = 'round'
    for (const ox of [-W, 0, W]) {
      ctx.beginPath()
      for (let x = 0; x <= W; x += 16) {
        const ph = (x / W) * Math.PI * 2 + phase
        const y = y0 + Math.sin(ph) * amp + Math.sin(2 * ph + 1.3) * amp * 0.22
        if (x === 0) ctx.moveTo(x + ox, y)
        else ctx.lineTo(x + ox, y)
      }
      ctx.stroke()
    }
  }

  // 手绘丝缕：清晰的风纹细线，密度减半（42 → 21 条），整周期正弦保证平铺无缝
  for (let i = 0; i < 21; i++) {
    const y0 = 14 + Math.random() * 100
    const amp = 2 + Math.random() * 5
    const phase = Math.random() * Math.PI * 2
    const thick = 1 + Math.random() * 2.4
    const alpha = 0.22 + Math.random() * 0.3
    ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`
    ctx.lineWidth = thick
    ctx.lineCap = 'round'
    for (const ox of [-W, 0, W]) {
      ctx.beginPath()
      for (let x = 0; x <= W; x += 16) {
        const ph = (x / W) * Math.PI * 2 + phase
        const y = y0 + Math.sin(ph) * amp + Math.sin(2 * ph + 1.1) * amp * 0.22
        if (x === 0) ctx.moveTo(x + ox, y)
        else ctx.lineTo(x + ox, y)
      }
      ctx.stroke()
    }
  }

  // 上下边缘渐隐（v 方向），让风片两缘柔和融入背景
  ctx.globalCompositeOperation = 'destination-in'
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.22, 'rgba(255,255,255,1)')
  g.addColorStop(0.78, 'rgba(255,255,255,1)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.globalCompositeOperation = 'source-over'
  return cv
}

function makeFallbackTexture() {
  // 无 DOM 环境（Node 纯逻辑测试）用 1×1 白色占位纹理
  const data = new Uint8Array([255, 255, 255, 255])
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat)
  tex.needsUpdate = true
  return tex
}

export class WindField {
  constructor() {
    this.group = new THREE.Group()
    this.ribbons = []

    const canvas = makeWindCanvas()

    for (let r = 0; r < RIBBONS; r++) {
      const dirs = new Float32Array(PATH_POINTS * 3)
      const s = {
        dirs,
        heading: [1, 0, 0],
        speed: 0.31 + Math.random() * 0.14,
        curSpeed: 0.25,
        phase: Math.random() * Math.PI * 2,
        widthPhase: Math.random() * Math.PI * 2,
        age: 0,
        life: 26 + Math.random() * 18,
        sampleDirs: new Float32Array(Math.ceil(PATH_POINTS / SAMPLE_STEP) * 3),
        sampleHead: new Float32Array(Math.ceil(PATH_POINTS / SAMPLE_STEP) * 3),
        sampleCount: 0,
        // 首片风初始出生在朝向相机的前半球，保证打开页面即可看到风带
        initDir: r === 0 ? [0.42, 0.18, 0.89] : null
      }
      this._resetPath(s)
      s.curSpeed = s.speed

      // 每片风一条独立纹理（同 canvas 克隆），各自滚动偏移
      let tex
      if (canvas) {
        tex = new THREE.CanvasTexture(canvas)
        tex.colorSpace = THREE.SRGBColorSpace
      } else {
        tex = makeFallbackTexture()
      }
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.ClampToEdgeWrapping
      tex.offset.x = Math.random()

      const verts = PATH_POINTS * 2
      const pos = new Float32Array(verts * 3)
      const uv = new Float32Array(verts * 2)
      for (let k = 0; k < PATH_POINTS; k++) {
        const u = (k / (PATH_POINTS - 1)) * TILE_U
        uv[k * 4] = u; uv[k * 4 + 1] = 0          // 左缘
        uv[k * 4 + 2] = u; uv[k * 4 + 3] = 1      // 右缘
      }
      // 索引：每个路径间隔两个三角形
      const idx = new Uint16Array((PATH_POINTS - 1) * 6)
      let ii = 0
      for (let k = 0; k < PATH_POINTS - 1; k++) {
        const a = k * 2, b = a + 1, c = a + 2, d = a + 3
        idx[ii++] = a; idx[ii++] = b; idx[ii++] = c
        idx[ii++] = b; idx[ii++] = d; idx[ii++] = c
      }

      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      geo.setIndex(new THREE.BufferAttribute(idx, 1))

      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        opacity: r === 0 ? 0.48 : 0.44
      })

      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false
      this.group.add(mesh)

      s.tex = tex
      s.geo = geo
      s.mat = mat
      s.mesh = mesh
      s.pos = pos
      this.ribbons.push(s)
    }

    this._rebuildRibbons()
  }

  /** 初始化/重生一片风带的路径：从随机位置开始，沿切向回溯铺出一整条蜿蜒带 */
  _resetPath(s) {
    let d0
    if (s.initDir) {
      const l = Math.hypot(s.initDir[0], s.initDir[1], s.initDir[2]) || 1
      d0 = [s.initDir[0] / l, s.initDir[1] / l, s.initDir[2] / l]
      s.initDir = null
    } else {
      d0 = randUnit()
    }
    const h0 = randomTangent(d0)
    s.dirs[0] = d0[0]; s.dirs[1] = d0[1]; s.dirs[2] = d0[2]
    const h = [h0[0], h0[1], h0[2]]
    const d = [d0[0], d0[1], d0[2]]
    const step = (s.speed * 0.675) / (3.3 * 60) // 路径点间角步长（与匀速推进时的点距一致）
    for (let k = 1; k < PATH_POINTS; k++) {
      // 反向（尾部方向）铺开：每步只转极小的角度（曲率半径远大于星球半径），
      // 只走大半径平缓弧线，禁止急转与小圈
      const curv = 0.30 + 0.12 * Math.sin(k * 0.02 + s.phase) + 0.05 * Math.sin(k * 0.045 + s.phase * 1.7)
      const ang = step * curv
      const ca = Math.cos(ang), sa = Math.sin(ang)
      const cx = d[1] * h[2] - d[2] * h[1]
      const cy = d[2] * h[0] - d[0] * h[2]
      const cz = d[0] * h[1] - d[1] * h[0]
      let hx = h[0] * ca + cx * sa, hy = h[1] * ca + cy * sa, hz = h[2] * ca + cz * sa
      const hd = hx * d[0] + hy * d[1] + hz * d[2]
      hx -= d[0] * hd; hy -= d[1] * hd; hz -= d[2] * hd
      const hl = Math.hypot(hx, hy, hz) || 1
      h[0] = hx / hl; h[1] = hy / hl; h[2] = hz / hl

      // 向尾部方向（-h）走一步
      let nx = d[0] - h[0] * step, ny = d[1] - h[1] * step, nz = d[2] - h[2] * step
      const nl = Math.hypot(nx, ny, nz) || 1
      d[0] = nx / nl; d[1] = ny / nl; d[2] = nz / nl
      // 同步旋转航向使切向仍与路径一致
      s.dirs[k * 3] = d[0]; s.dirs[k * 3 + 1] = d[1]; s.dirs[k * 3 + 2] = d[2]
    }
    s.heading[0] = h[0]; s.heading[1] = h[1]; s.heading[2] = h[2]
  }

  update(dt, time) {
    const h = Math.min(dt, 0.05)

    for (const s of this.ribbons) {
      s.age += h
      if (s.age > s.life) {
        s.age = 0
        s.life = 26 + Math.random() * 18
        s.speed = 0.31 + Math.random() * 0.14
        s.curSpeed = s.speed
        s.phase = Math.random() * Math.PI * 2
        this._resetPath(s)
      }

      const d = s.dirs
      // 1) 头部航向随机游走：转向角速度上限约 0.06 rad/s，只能走大半径缓弯
      const turn = Math.sin(time * 0.13 + s.phase) * 0.045 + Math.sin(time * 0.27 + s.phase * 1.7) * 0.018
      const a = turn * h
      const ca = Math.cos(a), sa = Math.sin(a)
      const nx0 = d[0], ny0 = d[1], nz0 = d[2]
      const cx = ny0 * s.heading[2] - nz0 * s.heading[1]
      const cy = nz0 * s.heading[0] - nx0 * s.heading[2]
      const cz = nx0 * s.heading[1] - ny0 * s.heading[0]
      let hx = s.heading[0] * ca + cx * sa
      let hy = s.heading[1] * ca + cy * sa
      let hz = s.heading[2] * ca + cz * sa
      const hd = hx * nx0 + hy * ny0 + hz * nz0
      hx -= nx0 * hd; hy -= ny0 * hd; hz -= nz0 * hd
      const hl = Math.hypot(hx, hy, hz) || 1
      s.heading[0] = hx / hl; s.heading[1] = hy / hl; s.heading[2] = hz / hl

      // 2) 头部沿球面前进：角速度 = 线速度 / 半径
      //    速度随时间起伏（阵风感，0.35~1.0 倍基准速度），不做匀速运动
      const g1 = 0.5 + 0.5 * Math.sin(time * 0.43 + s.phase)
      const g2 = 0.75 + 0.25 * Math.sin(time * 0.17 + s.phase * 2.1)
      const mod = 0.35 + 0.65 * g1 * g2
      s.curSpeed = s.speed * mod
      const r0 = surfaceRadius([nx0, ny0, nz0]) + RIBBON_HEIGHT
      const adv = (s.curSpeed / r0) * h
      let mx = nx0 + s.heading[0] * adv
      let my = ny0 + s.heading[1] * adv
      let mz = nz0 + s.heading[2] * adv
      const ml = Math.hypot(mx, my, mz) || 1
      mx /= ml; my /= ml; mz /= ml

      // 3) 整条路径后移一个点，头部写入新位置
      for (let k = PATH_POINTS - 1; k > 0; k--) {
        d[k * 3] = d[(k - 1) * 3]
        d[k * 3 + 1] = d[(k - 1) * 3 + 1]
        d[k * 3 + 2] = d[(k - 1) * 3 + 2]
      }
      d[0] = mx; d[1] = my; d[2] = mz

      // 4) 贴图流动：纹理沿路径向头部方向滚动，滚动速度随阵风起伏
      s.tex.offset.x = (s.tex.offset.x + h * 0.275 * mod) % 1
    }

    this._rebuildRibbons()
  }

  /** 由两片风带的路径点重建连续带状网格与受风采样点 */
  _rebuildRibbons() {
    for (const s of this.ribbons) {
      const d = s.dirs
      const pos = s.pos
      let v = 0
      const sampleDirs = s.sampleDirs
      const sampleHead = s.sampleHead
      let sampleCount = 0

      for (let k = 0; k < PATH_POINTS; k++) {
        const o = k * 3
        const dx = d[o], dy = d[o + 1], dz = d[o + 2]

        // 路径切向：前后点差投影到切平面
        const kp = Math.max(0, k - 1), kn = Math.min(PATH_POINTS - 1, k + 1)
        let tx = d[kp * 3] - d[kn * 3]
        let ty = d[kp * 3 + 1] - d[kn * 3 + 1]
        let tz = d[kp * 3 + 2] - d[kn * 3 + 2]
        const td = tx * dx + ty * dy + tz * dz
        tx -= dx * td; ty -= dy * td; tz -= dz * td
        const tl = Math.hypot(tx, ty, tz) || 1
        tx /= tl; ty /= tl; tz /= tl

        // 侧向量 = 法线 × 切向
        let sx = dy * tz - dz * ty
        let sy = dz * tx - dx * tz
        let sz = dx * ty - dy * tx
        const sl = Math.hypot(sx, sy, sz) || 1
        sx /= sl; sy /= sl; sz /= sl

        // 宽度沿路径两端收尖，中段最宽
        const u = k / (PATH_POINTS - 1)
        const taper = Math.pow(Math.sin(Math.PI * u), 0.55)
        const halfW = RIBBON_WIDTH * 0.5 * Math.max(0.02, taper)
          * (0.85 + 0.15 * Math.sin(time_noise(k, s.widthPhase)))

        const rr = surfaceRadius([dx, dy, dz]) + RIBBON_HEIGHT
        const bx = dx * rr, by = dy * rr, bz = dz * rr

        // 左缘
        pos[v++] = bx + sx * halfW; pos[v++] = by + sy * halfW; pos[v++] = bz + sz * halfW
        // 右缘
        pos[v++] = bx - sx * halfW; pos[v++] = by - sy * halfW; pos[v++] = bz - sz * halfW

        if (k % SAMPLE_STEP === 0 && sampleCount < sampleHead.length / 3) {
          const so = sampleCount * 3
          sampleDirs[so] = dx; sampleDirs[so + 1] = dy; sampleDirs[so + 2] = dz
          // 风速沿风带前进方向（与贴图流动方向一致：由尾吹向头）
          sampleHead[so] = tx; sampleHead[so + 1] = ty; sampleHead[so + 2] = tz
          sampleCount++
        }
      }
      s.sampleCount = sampleCount
      s.geo.attributes.position.needsUpdate = true
    }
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

    for (const s of this.ribbons) {
      const sd = s.sampleDirs
      const sh = s.sampleHead
      const n = s.sampleCount
      let best = -2, bestI = -1
      for (let i = 0; i < n; i++) {
        const o = i * 3
        const dot = dir[0] * sd[o] + dir[1] * sd[o + 1] + dir[2] * sd[o + 2]
        if (dot > best) { best = dot; bestI = i }
      }
      if (bestI < 0 || best < 0.55) continue
      const o = bestI * 3
      const infl = Math.exp((best - 1) / SPREAD) * (s.curSpeed || s.speed) * 3.2
      wx += sh[o] * infl
      wy += sh[o + 1] * infl
      wz += sh[o + 2] * infl
    }
    out[0] = wx; out[1] = wy; out[2] = wz
  }

  dispose() {
    for (const s of this.ribbons) {
      s.geo.dispose()
      s.mat.dispose()
      s.tex.dispose()
    }
  }
}

/** 路径宽度的小幅脉动，使用路径索引与相位产生柔和起伏 */
function time_noise(k, phase) {
  return k * 0.19 + phase
}