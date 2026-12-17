// ============================================================================
// 风场：2 股沿球面游走的气流 + 粒子模拟可视化 + 毛发受风采样
// ----------------------------------------------------------------------------
// 每片风是一条由 PATH_POINTS 个球面方向点组成的完整路径（头部在索引 0），
// 头部沿切向缓弯前进，剩余点依次后移；速度随双频阵风起伏（非匀速），
// 曲率半径远大于星球半径（禁止急转）。
// 可视化改为粒子模拟：每股气流拥有 PARTICLE_PER_STREAM 颗柔和光点粒子，
// 在球面上被风场向量平流输运 + 切向湍流摆动，带生命周期淡入淡出，
// 沿路径形成一条真实流动的粒子风带。
// sample(dir, time, out) 沿两股气流路径采样局部风速（指数衰减），驱动毛发。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius } from '../../planet/sphereSurface.js'

const RIBBONS = 2
const PATH_POINTS = 800       // 每股气流的路径采样点数（拉长整片风）
const SAMPLE_STEP = 10        // 受风采样时沿路径每 10 个点取一个
const SPREAD = 0.15           // 受风影响角宽
const PARTICLE_PER_STREAM = 620
const PARTICLE_ALT_MIN = 0.05 // 粒子离绒毛表面的最低高度
const PARTICLE_ALT_MAX = 0.26 // 粒子最高高度
const PARTICLE_LIFE_MIN = 2.2 // 单个粒子寿命范围（秒）
const PARTICLE_LIFE_MAX = 5.2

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

/** 两路切向湍流：让粒子在平流基础上带轻微卷曲的摆动 */
function turbTangent(dir, p, time, out) {
  const tx = dir[1] * p.pz - dir[2] * p.py
  const ty = dir[2] * p.px - dir[0] * p.pz
  const tz = dir[0] * p.py - dir[1] * p.px
  const f1 = Math.sin(time * 1.9 + p.phase) * 0.55 + Math.sin(time * 3.7 + p.phase * 2.3) * 0.25
  const f2 = Math.cos(time * 1.5 + p.phase * 1.4) * 0.45
  out[0] = tx * f1 + p.qx * f2
  out[1] = ty * f1 + p.qy * f2
  out[2] = tz * f1 + p.qz * f2
}

export class WindField {
  constructor() {
    this.group = new THREE.Group()
    this.ribbons = []

    // 粒子共享属性缓冲
    const total = RIBBONS * PARTICLE_PER_STREAM
    this.pPositions = new Float32Array(total * 3)
    this.pAlphas = new Float32Array(total)

    for (let r = 0; r < RIBBONS; r++) {
      const dirs = new Float32Array(PATH_POINTS * 3)
      const s = {
        dirs,
        heading: [1, 0, 0],
        speed: 0.62 + Math.random() * 0.28,
        curSpeed: 0.25,
        phase: Math.random() * Math.PI * 2,
        age: 0,
        life: 26 + Math.random() * 18,
        sampleDirs: new Float32Array(Math.ceil(PATH_POINTS / SAMPLE_STEP) * 3),
        sampleHead: new Float32Array(Math.ceil(PATH_POINTS / SAMPLE_STEP) * 3),
        sampleCount: 0,
        // 首股气流初始出生在朝向相机的前半球，保证打开页面即可看到风
        initDir: r === 0 ? [0.42, 0.18, 0.89] : null,
        particles: [],
        pBase: r * PARTICLE_PER_STREAM,
        pPos: new Float32Array(PARTICLE_PER_STREAM * 3)
      }
      this._resetPath(s)
      s.curSpeed = s.speed

      // 初始化粒子：分布在整条路径附近，随机相位/寿命/离面高度
      for (let i = 0; i < PARTICLE_PER_STREAM; i++) {
        const p = {
          dx: 0, dy: 0, dz: 1,
          alt: PPTalt(),
          age: Math.random() * PARTICLE_LIFE_MAX,
          life: PARTICLE_LIFE_MIN + Math.random() * (PARTICLE_LIFE_MAX - PARTICLE_LIFE_MIN),
          phase: Math.random() * Math.PI * 2,
          wobble: 0.35 + Math.random() * 0.65,
          size: 0.055 + Math.random() * 0.105,
          seed: Math.random() * 100,
          px: 0, py: 1, pz: 0,
          qx: 1, qy: 0, qz: 0
        }
        // 粒子在路径随机点附近出生（带切向随机偏移）
        const k = Math.floor(Math.random() * PATH_POINTS)
        const ox = dirs[k * 3], oy = dirs[k * 3 + 1], oz = dirs[k * 3 + 2]
        const t = randomTangent([ox, oy, oz])
        const t2 = randomTangent([ox, oy, oz])
        const spread = 0.02 + Math.random() * 0.075
        const s1 = (Math.random() * 2 - 1) * spread
        const s2 = (Math.random() * 2 - 1) * spread
        let x = ox + t[0] * s1 + t2[0] * s2
        let y = oy + t[1] * s1 + t2[1] * s2
        let z = oz + t[2] * s1 + t2[2] * s2
        const l = Math.hypot(x, y, z) || 1
        p.dx = x / l; p.dy = y / l; p.dz = z / l
        p.px = t[0]; p.py = t[1]; p.pz = t[2]
        p.qx = t2[0]; p.qy = t2[1]; p.qz = t2[2]
        s.particles.push(p)
      }
      this.ribbons.push(s)
    }

    // 粒子几何 + 着色器：柔边圆形光点
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPositions, 3))
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.pAlphas, 1))
    geo.setAttribute('aSize', new THREE.BufferAttribute(this._packSizes(), 1))
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uViewScale: { value: 900 } },
      vertexShader: /* glsl */`
        attribute float aAlpha;
        attribute float aSize;
        uniform float uViewScale;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uViewScale / max(1.5, -mv.z) * (0.65 + 0.6 * aAlpha), 1.0, 48.0);
          vAlpha = aAlpha;
        }
      `,
      fragmentShader: /* glsl */`
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.0, d);
          a = a * a;
          gl_FragColor = vec4(0.93, 0.98, 1.0, a * vAlpha * 0.86);
        }
      `
    })
    const points = new THREE.Points(geo, mat)
    points.frustumCulled = false
    points.renderOrder = 2
    this.group.add(points)
    this.points = points
    this.geo = geo
    this.mat = mat

    this._rebuildSamples()
    this._writeParticles(0)
  }

  _packSizes() {
    const total = RIBBONS * PARTICLE_PER_STREAM
    const arr = new Float32Array(total)
    let i = 0
    for (const s of this.ribbons) {
      for (const p of s.particles) arr[i++] = p.size
    }
    return arr
  }

  /** 初始化/重生一股气流的路径：从随机位置开始，沿切向回溯铺出一整条平缓长弧 */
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
    const step = (s.speed * 0.675) / (3.3 * 60)
    for (let k = 1; k < PATH_POINTS; k++) {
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

      let nx = d[0] - h[0] * step, ny = d[1] - h[1] * step, nz = d[2] - h[2] * step
      const nl = Math.hypot(nx, ny, nz) || 1
      d[0] = nx / nl; d[1] = ny / nl; d[2] = nz / nl
      s.dirs[k * 3] = d[0]; s.dirs[k * 3 + 1] = d[1]; s.dirs[k * 3 + 2] = d[2]
    }
    s.heading[0] = h[0]; s.heading[1] = h[1]; s.heading[2] = h[2]
  }

  /** 把粒子重生到该气流路径附近的随机位置 */
  _respawnParticle(s, p) {
    const d = s.dirs
    const k = Math.floor(Math.random() * PATH_POINTS)
    const ox = d[k * 3], oy = d[k * 3 + 1], oz = d[k * 3 + 2]
    const t = randomTangent([ox, oy, oz])
    const t2 = randomTangent([ox, oy, oz])
    const spread = 0.02 + Math.random() * 0.075
    const s1 = (Math.random() * 2 - 1) * spread
    const s2 = (Math.random() * 2 - 1) * spread
    let x = ox + t[0] * s1 + t2[0] * s2
    let y = oy + t[1] * s1 + t2[1] * s2
    let z = oz + t[2] * s1 + t2[2] * s2
    const l = Math.hypot(x, y, z) || 1
    p.dx = x / l; p.dy = y / l; p.dz = z / l
    p.px = t[0]; p.py = t[1]; p.pz = t[2]
    p.qx = t2[0]; p.qy = t2[1]; p.qz = t2[2]
    p.alt = PPTalt()
    p.life = PARTICLE_LIFE_MIN + Math.random() * (PARTICLE_LIFE_MAX - PARTICLE_LIFE_MIN)
    p.age = 0
    p.phase = Math.random() * Math.PI * 2
  }

  update(dt, time) {
    const h = Math.min(dt, 0.05)

    for (const s of this.ribbons) {
      s.age += h
      if (s.age > s.life) {
        s.age = 0
        s.life = 26 + Math.random() * 18
        s.speed = 0.62 + Math.random() * 0.28
        s.curSpeed = s.speed
        s.phase = Math.random() * Math.PI * 2
        this._resetPath(s)
      }

      const d = s.dirs
      // 1) 头部航向缓慢随机游走（大半径缓弯）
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

      // 2) 头部沿球面前进：阵风调制 0.35~1.0 倍基准速度
      const g1 = 0.5 + 0.5 * Math.sin(time * 0.43 + s.phase)
      const g2 = 0.75 + 0.25 * Math.sin(time * 0.17 + s.phase * 2.1)
      const mod = 0.35 + 0.65 * g1 * g2
      s.curSpeed = s.speed * mod
      const r0 = surfaceRadius([nx0, ny0, nz0])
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
    }

    // 用更新后的路径重建受风采样点，再推进粒子
    this._rebuildSamples()

    for (const s of this.ribbons) {
      const sd = s.sampleDirs
      const sh = s.sampleHead
      const n = s.sampleCount
      const turbVec = [0, 0, 0]
      const dirArr = [0, 0, 0]
      for (const p of s.particles) {
        p.age += h
        if (p.age >= p.life) this._respawnParticle(s, p)
        // 最近路径采样点：粒子沿该点切向平流，并被轻微拉回中心线，
        // 于是整股粒子流顺着弯曲路径整体向前流动
        let best = -2, bestI = 0
        for (let i = 0; i < n; i++) {
          const o = i * 3
          const dot = p.dx * sd[o] + p.dy * sd[o + 1] + p.dz * sd[o + 2]
          if (dot > best) { best = dot; bestI = i }
        }
        const o = bestI * 3
        const cx = sd[o], cy = sd[o + 1], cz = sd[o + 2]
        // 粒子相对中心线的切向偏移（投影到切平面）
        const od = p.dx * cx + p.dy * cy + p.dz * cz
        let ox = p.dx - cx * od, oy = p.dy - cy * od, oz = p.dz - cz * od
        // 切向：沿路径前进方向
        const tx = sh[o], ty = sh[o + 1], tz = sh[o + 2]
        dirArr[0] = p.dx; dirArr[1] = p.dy; dirArr[2] = p.dz
        turbTangent(dirArr, p, time, turbVec)
        const rp = surfaceRadius(dirArr)
        const kAdv = (h * 0.92) / (rp + 0.15)
        const flow = s.curSpeed * 2.35
        const restore = 0.62
        const vx = tx * flow - ox * restore + turbVec[0] * 0.34 * p.wobble
        const vy = ty * flow - oy * restore + turbVec[1] * 0.34 * p.wobble
        const vz = tz * flow - oz * restore + turbVec[2] * 0.34 * p.wobble
        let x = p.dx + vx * kAdv
        let y = p.dy + vy * kAdv
        let z = p.dz + vz * kAdv
        const l = Math.hypot(x, y, z) || 1
        p.dx = x / l; p.dy = y / l; p.dz = z / l
      }
    }

    this._writeParticles(time)
  }

  /** 由路径点更新受风采样点（每 SAMPLE_STEP 个点取一个，含切向） */
  _rebuildSamples() {
    for (const s of this.ribbons) {
      const d = s.dirs
      const sampleDirs = s.sampleDirs
      const sampleHead = s.sampleHead
      let sampleCount = 0
      for (let k = 0; k < PATH_POINTS; k += SAMPLE_STEP) {
        if (sampleCount >= sampleDirs.length / 3) break
        const o = k * 3
        const dx = d[o], dy = d[o + 1], dz = d[o + 2]
        const kp = Math.max(0, k - 1), kn = Math.min(PATH_POINTS - 1, k + 1)
        let tx = d[kp * 3] - d[kn * 3]
        let ty = d[kp * 3 + 1] - d[kn * 3 + 1]
        let tz = d[kp * 3 + 2] - d[kn * 3 + 2]
        const td = tx * dx + ty * dy + tz * dz
        tx -= dx * td; ty -= dy * td; tz -= dz * td
        const tl = Math.hypot(tx, ty, tz) || 1
        tx /= tl; ty /= tl; tz /= tl
        const so = sampleCount * 3
        sampleDirs[so] = dx; sampleDirs[so + 1] = dy; sampleDirs[so + 2] = dz
        sampleHead[so] = tx; sampleHead[so + 1] = ty; sampleHead[so + 2] = tz
        sampleCount++
      }
      s.sampleCount = sampleCount
    }
  }

  /** 把粒子状态写入渲染缓冲与每片气流位置数组 */
  _writeParticles(time) {
    const pos = this.pPositions
    const alpha = this.pAlphas
    for (const s of this.ribbons) {
      const pPos = s.pPos
      let base = s.pBase
      for (let i = 0; i < s.particles.length; i++) {
        const p = s.particles[i]
        const u = p.age / p.life
        const fade = Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, u))), 0.85)
        const flick = 0.72 + 0.28 * Math.sin(time * 2.3 + p.seed)
        const a = fade * flick
        const alt = p.alt + 0.025 * Math.sin(time * 1.7 + p.phase)
        const rr = surfaceRadius([p.dx, p.dy, p.dz]) + alt
        const px = p.dx * rr, py = p.dy * rr, pz = p.dz * rr
        pPos[i * 3] = px; pPos[i * 3 + 1] = py; pPos[i * 3 + 2] = pz
        pos[base * 3] = px; pos[base * 3 + 1] = py; pos[base * 3 + 2] = pz
        alpha[base] = a
        base++
      }
    }
    this.geo.attributes.position.needsUpdate = true
    this.geo.attributes.aAlpha.needsUpdate = true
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
    this.geo.dispose()
    this.mat.dispose()
  }
}

function PPTalt() {
  return PARTICLE_ALT_MIN + Math.random() * (PARTICLE_ALT_MAX - PARTICLE_ALT_MIN)
}