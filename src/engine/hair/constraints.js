// ============================================================================
// 毛发 · 约束投影
// ----------------------------------------------------------------------------
// 相邻质点保持静止节长（距离约束），发根固定、其余节点分担位移。
// 多轮迭代后发丝既柔顺又不会被拉直。形状记忆回位在 solver.js 的力积分中
// 完成，本模块只做几何投影。
// ============================================================================
import { STRANDS, NODES } from './particles.js'

/**
 * 距离约束：把每段发丝的长度拉回 restLen。
 * @param {Float32Array} pos 质点位置
 * @param {Float32Array} restLen 每段静止节长
 * @param {number} iterations 迭代轮数
 */
export function projectLength(pos, restLen, iterations = 2) {
  for (let k = 0; k < iterations; k++) {
    for (let i = 0; i < STRANDS; i++) {
      for (let j = 1; j < NODES; j++) {
        const po = (i * NODES + j - 1) * 3
        const co = (i * NODES + j) * 3
        const dx = pos[co] - pos[po]
        const dy = pos[co + 1] - pos[po + 1]
        const dz = pos[co + 2] - pos[po + 2]
        const dist = Math.hypot(dx, dy, dz) || 1e-6
        const target = restLen[i * (NODES - 1) + j - 1]
        const diff = (dist - target) / dist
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
  }
}

/** 把质点钳制在绒面之上，避免发丝穿入星球内部 */
export function clampAboveSurface(pos, o, surfaceRadius) {
  const x = pos[o], y = pos[o + 1], z = pos[o + 2]
  const d = Math.hypot(x, y, z) || 1e-6
  const nx = x / d, ny = y / d, nz = z / d
  const minR = surfaceRadius([nx, ny, nz]) + 0.005
  if (d < minR) {
    pos[o] = nx * minR; pos[o + 1] = ny * minR; pos[o + 2] = nz * minR
  }
}
