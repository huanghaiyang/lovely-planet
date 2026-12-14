// ============================================================================
// 体积云 · 密度与外观场
// ----------------------------------------------------------------------------
// 把噪声采样转成云团的密度、可见度、尺寸与明暗色调。coverage 由天气系统
// 联动，控制整体云量；边缘绒团偏灰蓝、内核偏亮白。
// ============================================================================
import { fbm, ridged, turbulence } from './noise.js'

const CORE = [1, 1, 1]
const EDGE = [0.79, 0.84, 0.93]

/** 采样某颗绒团的密度 [0,1]，随时间缓慢演变 */
export function sampleDensity(seed, t) {
  const base = fbm(seed * 10, t * 0.12, 0, 4)
  const edge = ridged(seed * 5, 0, t * 0.08, 3)
  const chipped = turbulence(seed * 3, t * 0.1, 2)
  return Math.min(1, base * 0.7 + edge * 0.2 + chipped * 0.1)
}

/** 绒团基准尺寸 */
export function puffSize(seed) {
  return 0.26 + seed * 0.32
}

/** 绒团不透明度：云量 × 密度衰减 */
export function puffOpacity(seed, coverage) {
  const density = sampleDensity(seed, 0)
  return Math.max(0, coverage * (0.35 + density * 0.65) - 0.12) * 0.65
}

/** 明暗色调：edgeMix 0 为内核亮白，1 为外缘灰蓝，返回 [r,g,b] */
export function tint(edgeMix) {
  const t = Math.min(1, Math.max(0, edgeMix))
  return [
    CORE[0] + (EDGE[0] - CORE[0]) * t,
    CORE[1] + (EDGE[1] - CORE[1]) * t,
    CORE[2] + (EDGE[2] - CORE[2]) * t
  ]
}

/** 云团呼吸缩放 */
export function breathe(seed, t) {
  return 1 + Math.sin(t * 0.8 + seed * 9) * 0.08
}
