// ============================================================================
// 风场：2 股沿球面游走的气流 + 路径流线粒子模拟 + 默认微风 + 毛发受风采样
// ----------------------------------------------------------------------------
// 每股气流是一条由 PATH_POINTS 个球面方向点组成的完整路径（头部在索引 0）：
// 头部沿切向缓慢转向前进，路径点依次后移；转向角速度硬限幅、曲率半径
// 远大于星球半径，从根源上禁止 V 形/锐角急转弯；速度随双频阵风起伏。
// 粒子沿路径参数 k 单调推进（而非最近点吸附），位置由路径方向与切平面
// 偏移连续插值得到，流线严格光滑，不会出现折线或 V 形拐点。
// 默认微风：sample() 在所有球面方向叠加切平面内的环流微风，让整颗星球
// 表面的毛发始终有轻柔起伏。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius } from '../../planet/sphereSurface.js'

const RIBBONS = 2
const PATH_POINTS = 800       // 每股气流的路径采样点数
const SAMPLE_STEP = 10        // 受风采样时沿路径每 10 个点取一个
const SPREAD = 0.15           // 受风影响角宽
const PARTICLE_PER_STREAM = 640
const PARTICLE_ALT_MIN = 0.05 // 粒子离绒毛表面的最低高度
const PARTICLE_ALT_MAX = 0.26 // 粒子最高高度
const PARTICLE_ADVANCE = 150  // 粒子沿路径每秒推进的索引数（沿流线的线速度）
const BREEZE_SPEED = 0.68     // 全球默认微风强度（切向，再次 ×2）
const MAX_DEV = 0.55          // 气流航向相对锚定大圆航向的最大偏角（rad），结构上禁止掉头回折
const THETA_RATE = 0.06       // 偏航角变化速率上限（rad/s），平缓缓弯
const MAX_SURFACE_RADIUS = 3.0 + 0.46 + 0.03 // 星球隆起最大半径 + 安全余量（禁止闯入星球内部）
const SEP_START = 0.85        // 两股气流开始互相避让的角距（rad）
const SEP_RESET = 0.26        // 角距小于此值时强制重置其中一股气流（禁止交会）
const SEP_SPAWN = 1.05        // 新生气流与另一股气流路径的最小角距（rad）
const SEP_ARC = 0.88          // 新生整条路径弧与另一股气流路径的最小角距（rad）
const LATERAL_MAX = 0.124     // 粒子横向散布最大角偏移（宽度 ×2）
const FADE_TIME = 3.0         // 气流淡出/淡入时长（秒），放缓过渡禁止突然消失
const SELF_SKIP = 140         // （保留常量）自避让忽略头部最近的路径点数
const SELF_SEP_START = 0.50   // （保留常量）与自身旧路径开始避让的角距（rad）
const SELF_SEP_RESET = 0.26   // （保留常量）与自身旧路径过近则淡出换位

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

export class WindField {
  constructor() {
    this.group = new THREE.Group()
    this.ribbons = []

    const total = RIBBONS * PARTICLE_PER_STREAM
    this.pPositions = new Float32Array(total * 3)
    this.pAlphas = new Float32Array(total)

    for (let r = 0; r < RIBBONS; r++) {
      const dirs = new Float32Array(PATH_POINTS * 3)
      const s = {
        dirs,
        heading: [1, 0, 0],
        anchor: [1, 0, 0],
        theta: 0,
        speed: 0.62 + Math.random() * 0.28,
        curSpeed: 0.5,
        phase: Math.random() * Math.PI * 2,
        breathPhase: Math.random() * Math.PI * 2,
        fade: 1,
        fadeDir: 0,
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
      // 先登记再生成路径：第二股气流出生选点时会避开第一股气流
      this.ribbons.push(s)
      this._resetPath(s)
      s.curSpeed = s.speed

      for (let i = 0; i < PARTICLE_PER_STREAM; i++) {
        const p = {
          k: 0,
          alt: 0,
          phase: Math.random() * Math.PI * 2,
          wobble: 0.45 + Math.random() * 0.55,
          size: 0.055 + Math.random() * 0.105,
          seed: Math.random() * 100,
          lat1: 0, lat2: 0
        }
        this._respawnParticle(s, p)
        // 初始铺满整条路径，避免启动瞬间只有尾部有粒子
        p.k = Math.random() * (PATH_POINTS - 2)
        s.particles.push(p)
      }
    }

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

  /** 到其它气流路径采样点的最小角距（余弦值越大越近）；返回最大余弦 */
  _closestToOthers(s, dir, exclude) {
    let worst = -1
    for (const o of this.ribbons) {
      if (o === s || o === exclude) continue
      const n = o.sampleCount
      if (n > 0) {
        const sd = o.sampleDirs
        for (let i = 0; i < n; i++) {
          if (i % 2 !== 0 && n > 24) continue
          const k = i * 3
          const dot = dir[0] * sd[k] + dir[1] * sd[k + 1] + dir[2] * sd[k + 2]
          if (dot > worst) worst = dot
        }
      } else {
        // 采样点尚未构建（构造阶段）：直接扫描路径本体，避免两股气流初始重叠
        const dd = o.dirs
        for (let j = 0; j < PATH_POINTS; j += 8) {
          const k = j * 3
          const dot = dir[0] * dd[k] + dir[1] * dd[k + 1] + dir[2] * dd[k + 2]
          if (dot > worst) worst = dot
        }
      }
    }
    return worst
  }

  /** 候选路径弧与其它气流路径的最大点积余弦（越小越远） */
  _arcSeparation(s, arr) {
    let worst = -1
    for (const o of this.ribbons) {
      if (o === s) continue
      const dd = o.dirs
      for (let a = 0; a < PATH_POINTS; a += 6) {
        const ax = arr[a * 3], ay = arr[a * 3 + 1], az = arr[a * 3 + 2]
        for (let b = 0; b < PATH_POINTS; b += 8) {
          const dot = ax * dd[b * 3] + ay * dd[b * 3 + 1] + az * dd[b * 3 + 2]
          if (dot > worst) worst = dot
        }
      }
    }
    return worst
  }

  /** 初始化/重生一股气流的路径：随机选址 + 生成平缓长弧，
   *  并校验整条弧与另一股气流路径保持足够角距（杜绝交会），不合格则重新选址。 */
  _resetPath(s) {
    const step = (s.speed * 0.675) / (3.3 * 60)
    const arc = new Float32Array(PATH_POINTS * 3)
    let bestArc = null
    let bestDot = 2
    const initDir = s.initDir
    for (let attempt = 0; attempt < 28; attempt++) {
      let d0
      if (initDir && attempt === 0) {
        const l = Math.hypot(initDir[0], initDir[1], initDir[2]) || 1
        d0 = [initDir[0] / l, initDir[1] / l, initDir[2] / l]
      } else {
        d0 = randUnit()
      }
      const h0 = randomTangent(d0)
      arc[0] = d0[0]; arc[1] = d0[1]; arc[2] = d0[2]
      const h = [h0[0], h0[1], h0[2]]
      const d = [d0[0], d0[1], d0[2]]
      for (let k = 1; k < PATH_POINTS; k++) {
        // 反向（尾部方向）铺开：曲率恒为正且平滑变化，单侧大弧无尖角无回折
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
        arc[k * 3] = d[0]; arc[k * 3 + 1] = d[1]; arc[k * 3 + 2] = d[2]
      }
      const sep = this._arcSeparation(s, arc)
      if (sep < bestDot) {
        bestDot = sep
        bestArc = arc.slice()
      }
      // 整条弧都与另一股气流保持 ≥ SEP_ARC 的角距才接受
      if (sep < Math.cos(SEP_ARC)) break
    }
    s.initDir = null
    if (bestArc) s.dirs.set(bestArc)
    // 注意：生成循环末尾的 h 是“尾部处”的切向，不能当头部前进方向。
    // 头部前进方向取索引 0 → 1 的方向（从尾部指向头部），
    // 否则新气流一出生就会沿自己的尾巴往回走（回折）。
    let fx = s.dirs[0] - s.dirs[3]
    let fy = s.dirs[1] - s.dirs[4]
    let fz = s.dirs[2] - s.dirs[5]
    const fl = Math.hypot(fx, fy, fz) || 1
    fx /= fl; fy /= fl; fz /= fl
    s.heading[0] = fx; s.heading[1] = fy; s.heading[2] = fz
    s.anchor[0] = fx; s.anchor[1] = fy; s.anchor[2] = fz
    s.theta = 0
  }

  /** 粒子在气流尾部重生：k 从接近 PATH_POINTS 处开始，随流线一路推进到头部 */
  _respawnParticle(s, p) {
    p.k = PATH_POINTS * (0.72 + 0.27 * Math.random())
    p.alt = PARTICLE_ALT_MIN + Math.random() * (PARTICLE_ALT_MAX - PARTICLE_ALT_MIN)
    p.phase = Math.random() * Math.PI * 2
    p.lat1 = 0.024 + Math.random() * LATERAL_MAX
    p.lat2 = 0.024 + Math.random() * LATERAL_MAX
  }

  update(dt, time) {
    const h = Math.min(dt, 0.05)

    for (const s of this.ribbons) {
      s.age += h

      // 0) 淡出/淡入状态机：任何换位都先淡出再淡入，禁止气流突然消失
      if (s.fadeDir < 0) {
        s.fade -= h / FADE_TIME
        if (s.fade <= 0) {
          s.fade = 0
          s.fadeDir = 1
          s.age = 0
          s.life = 26 + Math.random() * 18
          s.speed = 0.62 + Math.random() * 0.28
          s.curSpeed = s.speed
          s.phase = Math.random() * Math.PI * 2
          s.breathPhase = Math.random() * Math.PI * 2
          this._resetPath(s)
          this._rebuildSamples()
          for (const p of s.particles) p.k = Math.random() * (PATH_POINTS - 2)
        }
      } else if (s.fadeDir > 0) {
        s.fade = Math.min(1, s.fade + h / FADE_TIME)
        if (s.fade >= 1) s.fadeDir = 0
      }
      if (s.age > s.life && s.fadeDir === 0) s.fadeDir = -1
      // 淡出期间冻结气流（不前进、不移动），保证淡出过程中不会与其他气流交会
      if (s.fadeDir < 0) continue

      const d = s.dirs
      const nx0 = d[0], ny0 = d[1], nz0 = d[2]

      // 1) 避让另一股气流 → 目标偏航角（相对锚定航向，限幅 ±MAX_DEV）
      let desired = null
      if (s.fadeDir === 0) {
        const cosStart = Math.cos(SEP_START), cosReset = Math.cos(SEP_RESET)
        const an = s.anchor
        for (const o of this.ribbons) {
          if (o === s) continue
          const sd = o.sampleDirs
          const n = o.sampleCount
          let best = -2, bestI = -1
          for (let i = 0; i < n; i++) {
            const k = i * 3
            const dot = nx0 * sd[k] + ny0 * sd[k + 1] + nz0 * sd[k + 2]
            if (dot > best) { best = dot; bestI = i }
          }
          if (bestI < 0) continue
          if (best > cosReset) { s.fadeDir = -1; break }
          if (best > cosStart) {
            const k = bestI * 3
            const px = sd[k], py = sd[k + 1], pz = sd[k + 2]
            const dotp = nx0 * px + ny0 * py + nz0 * pz
            let ax = nx0 - px * dotp, ay = ny0 - py * dotp, az = nz0 - pz * dotp
            const ad = ax * nx0 + ay * ny0 + az * nz0
            ax -= nx0 * ad; ay -= ny0 * ad; az -= nz0 * ad
            const al = Math.hypot(ax, ay, az)
            if (al > 1e-6) {
              ax /= al; ay /= al; az /= al
              const sx = ny0 * an[2] - nz0 * an[1]
              const sy = nz0 * an[0] - nx0 * an[2]
              const sz = nx0 * an[1] - ny0 * an[0]
              const cA = an[0] * ax + an[1] * ay + an[2] * az
              const sA = sx * ax + sy * ay + sz * az
              desired = Math.atan2(sA, cA)
            }
          }
        }
      }

      // 2) 偏航角动力学：航向锚定在大圆测地线上（平行输运），只允许
      //    ±MAX_DEV 的缓偏，总转角结构性受限，永远无法掉头/回折
      let target
      if (desired !== null) {
        target = Math.max(-MAX_DEV, Math.min(MAX_DEV, desired))
      } else {
        target = Math.sin(time * 0.23 + s.phase) * 0.22 + Math.sin(time * 0.41 + s.phase * 1.9) * 0.10
        target = Math.max(-MAX_DEV, Math.min(MAX_DEV, target))
      }
      let dTheta = (target - s.theta) * 1.3
      dTheta = Math.max(-THETA_RATE, Math.min(THETA_RATE, dTheta))
      s.theta = Math.max(-MAX_DEV, Math.min(MAX_DEV, s.theta + dTheta * h))

      // 3) 由锚定航向绕法线旋转 θ 得到当前航向
      const an2 = s.anchor
      const ct = Math.cos(s.theta), st = Math.sin(s.theta)
      const rx = ny0 * an2[2] - nz0 * an2[1]
      const ry = nz0 * an2[0] - nx0 * an2[2]
      const rz = nx0 * an2[1] - ny0 * an2[0]
      let hx = an2[0] * ct + rx * st
      let hy = an2[1] * ct + ry * st
      let hz = an2[2] * ct + rz * st
      const hd = hx * nx0 + hy * ny0 + hz * nz0
      hx -= nx0 * hd; hy -= ny0 * hd; hz -= nz0 * hd
      const hl = Math.hypot(hx, hy, hz) || 1
      hx /= hl; hy /= hl; hz /= hl
      s.heading[0] = hx; s.heading[1] = hy; s.heading[2] = hz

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

      // 锚定航向沿球面平行输运到新切平面（保持与大圆测地线一致的参考方向）
      const an3 = s.anchor
      let kx = ny0 * mz - nz0 * my
      let ky = nz0 * mx - nx0 * mz
      let kz = nx0 * my - ny0 * mx
      const kl = Math.hypot(kx, ky, kz)
      if (kl > 1e-9) {
        kx /= kl; ky /= kl; kz /= kl
        const delta = Math.atan2(kl, nx0 * mx + ny0 * my + nz0 * mz)
        const cd = Math.cos(delta), sd = Math.sin(delta)
        const qx = ky * an3[2] - kz * an3[1]
        const qy = kz * an3[0] - kx * an3[2]
        const qz = kx * an3[1] - ky * an3[0]
        const kd = kx * an3[0] + ky * an3[1] + kz * an3[2]
        let ax2 = an3[0] * cd + qx * sd + kx * kd * (1 - cd)
        let ay2 = an3[1] * cd + qy * sd + ky * kd * (1 - cd)
        let az2 = an3[2] * cd + qz * sd + kz * kd * (1 - cd)
        const ad2 = ax2 * mx + ay2 * my + az2 * mz
        ax2 -= mx * ad2; ay2 -= my * ad2; az2 -= mz * ad2
        const al2 = Math.hypot(ax2, ay2, az2) || 1
        an3[0] = ax2 / al2; an3[1] = ay2 / al2; an3[2] = az2 / al2
      }

      // 3) 整条路径后移一个点，头部写入新位置
      for (let k = PATH_POINTS - 1; k > 0; k--) {
        d[k * 3] = d[(k - 1) * 3]
        d[k * 3 + 1] = d[(k - 1) * 3 + 1]
        d[k * 3 + 2] = d[(k - 1) * 3 + 2]
      }
      d[0] = mx; d[1] = my; d[2] = mz

      // 4) 粒子沿路径参数推进：路径整体后移 1 点/帧，粒子自身向前推进，
      //    净效果是粒子贴着流线从尾部平滑流向头部
      const advance = PARTICLE_ADVANCE * h * (0.55 + 0.75 * mod)
      for (const p of s.particles) {
        p.k += 60 * h - advance
        if (p.k <= 2) this._respawnParticle(s, p)
        else if (p.k > PATH_POINTS - 1) p.k = PATH_POINTS - 1
      }
    }

    this._rebuildSamples()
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
      const d = s.dirs
      const pPos = s.pPos
      let base = s.pBase
      for (let i = 0; i < s.particles.length; i++) {
        const p = s.particles[i]
        const kk = Math.max(0, Math.min(PATH_POINTS - 1.001, p.k))
        const i0 = Math.floor(kk)
        const f = kk - i0
        const o0 = i0 * 3, o1 = (i0 + 1) * 3
        // 沿路径方向线性插值并归一化：位置沿流线连续变化，无折线跳变
        let dx = d[o0] + (d[o1] - d[o0]) * f
        let dy = d[o0 + 1] + (d[o1 + 1] - d[o0 + 1]) * f
        let dz = d[o0 + 2] + (d[o1 + 2] - d[o0 + 2]) * f
        const dl = Math.hypot(dx, dy, dz) || 1
        dx /= dl; dy /= dl; dz /= dl

        // 切向（沿流线前进方向）
        const kp = Math.max(0, i0 - 1), kn = Math.min(PATH_POINTS - 1, i0 + 1)
        let tx = d[kp * 3] - d[kn * 3]
        let ty = d[kp * 3 + 1] - d[kn * 3 + 1]
        let tz = d[kp * 3 + 2] - d[kn * 3 + 2]
        const td = tx * dx + ty * dy + tz * dz
        tx -= dx * td; ty -= dy * td; tz -= dz * td
        const tl = Math.hypot(tx, ty, tz) || 1
        tx /= tl; ty /= tl; tz /= tl
        // 侧向 = 法线 × 切向
        const sx = dy * tz - dz * ty
        const sy = dz * tx - dx * tz
        const sz = dx * ty - dy * tx

        // 宽度呼吸：沿路径的散开/聚拢波（聚拢时贴紧中心线，散开时大幅展宽），
        // 波峰随气流方向缓慢传播，让气流边流动边自然收放
        const wave = 0.28 + 0.87 * (0.5 + 0.5 * Math.sin(time * 0.55 + kk * 0.011 + s.breathPhase))
        // 切平面内的柔和摆动偏移
        const w1 = (p.lat1 * wave + 0.036 * Math.sin(time * 1.6 + p.phase) * p.wobble) * p.wobble
        const w2 = p.lat2 * wave + 0.032 * Math.cos(time * 1.25 + p.phase * 1.7) * p.wobble
        let ox = dx + tx * w1 + sx * w2
        let oy = dy + ty * w1 + sy * w2
        let oz = dz + tz * w1 + sz * w2
        const ol = Math.hypot(ox, oy, oz) || 1
        ox /= ol; oy /= ol; oz /= ol

        const u = Math.max(0, Math.min(1, kk / (PATH_POINTS - 1)))
        const fade = Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.85)
        const flick = 0.72 + 0.28 * Math.sin(time * 2.3 + p.seed)
        const a = fade * flick * s.fade
        const alt = p.alt + 0.025 * Math.sin(time * 1.7 + p.phase)
        // 严格在星球外表之上：取（局部表面 + 高度）与（隆起最大半径 + 高度）的较大值，
        // 保证不规则山丘处粒子也绝不闯入星球模型内部
        const rr = Math.max(surfaceRadius([ox, oy, oz]), MAX_SURFACE_RADIUS) + alt
        const px = ox * rr, py = oy * rr, pz = oz * rr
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
   * 采样某球面方向的局部风速向量（切平面坐标），写入 out 复用数组。
   * 包含全球默认微风 + 两股气流的局地强风。
   * @param {number[]} dir 单位方向
   * @param {number} time 全局时间
   * @param {number[]} out 输出向量
   */
  sample(dir, time, out) {
    const dx = dir[0], dy = dir[1], dz = dir[2]
    // 默认微风：沿球面传播的行进阵风波（不是静止的恒定风，否则毛发只是
    // 被静态吹歪、看起来毫无动感）。波前随时间扫过整颗星球，
    // 让每一片区域的毛发依次起伏、方向也随之摆动。
    const ph1 = time * 1.15 - (dx * 3.4 + dy * 2.1 + dz * 2.7)
    const ph2 = time * 0.83 + (dx * 2.2 - dy * 3.3 + dz * 1.9)
    const ph3 = time * 1.57 - (dx * 1.7 - dy * 2.9 + dz * 3.8)
    // 阵风包络：0.18~1.0 起伏，波前之间有明显强弱交替
    const gust = 0.58 + 0.42 * Math.sin(ph1) * (0.65 + 0.35 * Math.sin(ph3))
    // e1 = up × dir（绕自转轴的切向环流方向）
    let e1x = dz, e1y = 0, e1z = -dx
    let e1l = Math.hypot(e1x, e1y, e1z)
    if (e1l < 1e-4) { e1x = 1; e1y = 0; e1z = 0; e1l = 1 }
    e1x /= e1l; e1y /= e1l; e1z /= e1l
    // e2 = dir × e1（第二切向，提供垂直方向的起伏摆动）
    const e2x = dy * e1z - dz * e1y
    const e2y = dz * e1x - dx * e1z
    const e2z = dx * e1y - dy * e1x
    // 主风向随波前改变符号/强度，叠加第二切向的横摆
    const swirl = BREEZE_SPEED * gust * (0.75 + 0.25 * Math.cos(ph1 - 0.6))
    const cross = BREEZE_SPEED * (0.42 * Math.sin(ph2) + 0.22 * Math.sin(ph3 + 0.8))
    let wx = e1x * swirl + e2x * cross
    let wy = e1y * swirl + e2y * cross
    let wz = e1z * swirl + e2z * cross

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
      const infl = Math.exp((best - 1) / SPREAD) * (s.curSpeed || s.speed) * 3.2 * (s.fade ?? 1)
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