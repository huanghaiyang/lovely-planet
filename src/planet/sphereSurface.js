// ============================================================================
// 球形星球共享模型：物理层（中心引力 + 球面碰撞）与渲染层共用同一套参数，
// 保证碰撞面与可见绒面完全贴合。配色为宽域平滑渐变 + 细噪声起伏。
// ============================================================================
import * as THREE from 'three'

export const PLANET_RADIUS = 3.0
export const PLANET_GRAVITY = 6.0 // 指向球心的重力加速度

export const PALETTE = {
  sky: 0xbfe6ff,
  skyDeep: 0x9fd6ff,
  blue: 0x82a0ec,      // 参考图左侧矢车菊蓝绒丘
  purple: 0xc6aadd,    // 参考图右侧薰衣草紫绒丘
  grass: 0x9de976,     // 前景荧光草绿
  grassDeep: 0x63c953,  // 草坡背光深绿
  pink: 0xffc6dd,
  white: 0xfff8f0,
  lemon: 0xffef8a,
  ghost: 0xfff3e6
}

// 球面“色块山丘”：方向(单位向量) + 隆起高度 + 色调 + 角宽（宽域，过渡柔和）
const BLOBS = [
  { dir: [-0.72, 0.08, 0.69], h: 0.42, tone: 'blue',   spread: 0.28 },
  { dir: [ 0.72, 0.14, 0.68], h: 0.44, tone: 'purple', spread: 0.28 },
  { dir: [-0.28, -0.42, 0.86], h: 0.12, tone: 'grass', spread: 0.20 },
  { dir: [ 0.30, -0.44, 0.85], h: 0.12, tone: 'grass', spread: 0.20 }
]

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x }

// 确定性 3D 值噪声（渲染层细起伏用；物理层只取大尺度隆起）
function hash3(x, y, z) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return n - Math.floor(n)
}
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const xf = x - xi, yf = y - yi, zf = z - zi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf)
  const lerp = (a, b, t) => a + (b - a) * t
  const c000 = hash3(xi, yi, zi),     c100 = hash3(xi + 1, yi, zi)
  const c010 = hash3(xi, yi + 1, zi), c110 = hash3(xi + 1, yi + 1, zi)
  const c001 = hash3(xi, yi, zi + 1), c101 = hash3(xi + 1, yi, zi + 1)
  const c011 = hash3(xi, yi + 1, zi + 1), c111 = hash3(xi + 1, yi + 1, zi + 1)
  return lerp(
    lerp(lerp(c000, c100, u), lerp(c010, c110, u), v),
    lerp(lerp(c001, c101, u), lerp(c011, c111, u), v), w)
}

/** 球面上某方向的隆起高度（相对基准半径） */
export function surfaceHeight(dir) {
  const d = normalize(dir)
  let h = 0
  for (const b of BLOBS) {
    const dot = d[0] * b.dir[0] + d[1] * b.dir[1] + d[2] * b.dir[2]
    const w = Math.exp((dot - 1) / b.spread)
    h += b.h * w
  }
  // 细噪声起伏，让绒面不是光滑球面
  h += (noise3(d[0] * 6, d[1] * 6, d[2] * 6) - 0.5) * 0.03
  return Math.min(Math.max(h, 0), 0.46)
}

/** 球面在某方向的实际半径（基准 + 隆起） */
export function surfaceRadius(dir) {
  return PLANET_RADIUS + surfaceHeight(dir)
}

/** 各色调在该方向的权重之和（用于物理/渲染对齐） */
function blobWeights(d) {
  let wBlue = 0, wPurple = 0, wGrass = 0
  for (const b of BLOBS) {
    const dot = d[0] * b.dir[0] + d[1] * b.dir[1] + d[2] * b.dir[2]
    const w = Math.exp((dot - 1) / b.spread)
    if (b.tone === 'blue') wBlue += w
    else if (b.tone === 'purple') wPurple += w
    else wGrass += w
  }
  return { wBlue, wPurple, wGrass }
}

/** 该方向的基底配色 { r,g,b } 0~1：宽域平滑渐变 + 丘顶提亮/谷地压暗 */
export function surfaceColor(dir) {
  const d = normalize(dir)
  const { wBlue, wPurple, wGrass } = blobWeights(d)
  const total = wBlue + wPurple + wGrass + 1e-6

  const cGrass = new THREE.Color(PALETTE.grass)
  const cBlue = new THREE.Color(PALETTE.blue)
  const cPurple = new THREE.Color(PALETTE.purple)
  const cDeep = new THREE.Color(PALETTE.grassDeep)

  const c = cGrass.clone()
  const nb = wBlue / total, np = wPurple / total
  // 蓝紫之间先互相过渡，再与草绿融合；因子略大于 1 让山丘色占据侧半面
  c.lerp(cBlue, clamp01(nb * 1.35))
  c.lerp(cPurple, clamp01(np * 1.35))

  // 前景偏下区域压深草绿，增加层次
  const front = clamp01((-d[1] + 0.2) * 0.9)
  c.lerp(cDeep, front * 0.3 * (1 - Math.max(nb, np)))

  // 丘顶提亮、谷地压暗（绒面受光感）
  const h = surfaceHeight(d)
  const shade = 0.9 + clamp01(h / 0.4) * 0.16
  // 细噪声造成绒面斑驳明暗
  const n = noise3(d[0] * 10 + 3, d[1] * 10, d[2] * 10)
  c.multiplyScalar(shade * (0.94 + n * 0.12))
  return [clamp01(c.r), clamp01(c.g), clamp01(c.b)]
}

/** 把对象贴到球面：位置沿法线抬高 offset，局部 +Y 对齐球面法线 */
export function placeOnSurface(object, dir, offset = 0.1) {
  const n = new THREE.Vector3(...normalize(dir))
  const r = surfaceRadius(n.toArray()) + offset
  object.position.copy(n.clone().multiplyScalar(r))
  const up = new THREE.Vector3(0, 1, 0)
  object.quaternion.setFromUnitVectors(up, n)
  return n
}

/** 生成一个随机球面方向，可带朝向偏好 */
export function randomDir(bias = [0, 0, 1]) {
  const v = [
    (Math.random() - 0.5) * 2 + bias[0],
    (Math.random() - 0.5) * 1.2 + bias[1],
    (Math.random() - 0.5) * 2 + bias[2]
  ]
  return normalize(v)
}
