// ============================================================================
// 果冻 · 软体约束
// ----------------------------------------------------------------------------
// 形状记忆（拉回静止外形）、内部压力（径向膨胀）、运动轴向拉伸（沿速度
// 方向拉长、垂直方向收扁）。弹簧连通约束在 springs.js，本模块处理
// 全局形态与体积项。
// ============================================================================

/** 形状记忆：质点向静止位置回位，速度同步松弛 */
export function shapeMemory(pos, rest, vel, stiffness, dt) {
  for (let i = 0; i < pos.length; i += 3) {
    vel[i] += (rest[i] - pos[i]) * stiffness * dt
    vel[i + 1] += (rest[i + 1] - pos[i + 1]) * stiffness * dt
    vel[i + 2] += (rest[i + 2] - pos[i + 2]) * stiffness * dt
  }
}

/** 内部压力：沿静止法线方向整体膨胀 */
export function pressureInflate(pos, rest, pressure) {
  for (let i = 0; i < rest.length; i += 3) {
    const rl = Math.hypot(rest[i], rest[i + 1], rest[i + 2]) || 1e-6
    const nx = rest[i] / rl, ny = rest[i + 1] / rl, nz = rest[i + 2] / rl
    pos[i] += nx * (pressure - 1) * rl * 0.5
    pos[i + 1] += ny * (pressure - 1) * rl * 0.5
    pos[i + 2] += nz * (pressure - 1) * rl * 0.5
  }
}

/**
 * 运动轴向拉伸：平行速度轴拉长，垂直方向收扁
 * @param {Float32Array} pos 写入目标位置
 * @param {Float32Array} rest 静止位置
 * @param {number[]} axis 单位运动轴
 * @param {number} stretch 拉伸量 [-]
 */
export function stretchAlongAxis(pos, rest, axis, stretch) {
  const along = 1 + stretch
  const across = 1 - stretch * 0.6
  const ax = axis[0], ay = axis[1], az = axis[2]
  for (let i = 0; i < rest.length; i += 3) {
    const rl = Math.hypot(rest[i], rest[i + 1], rest[i + 2]) || 1e-6
    const nx = rest[i] / rl, ny = rest[i + 1] / rl, nz = rest[i + 2] / rl
    const proj = nx * ax + ny * ay + nz * az
    const px = ax * proj, py = ay * proj, pz = az * proj
    const cx = nx - px, cy = ny - py, cz = nz - pz
    pos[i] = (px * along + cx * across) * rl
    pos[i + 1] = (py * along + cy * across) * rl
    pos[i + 2] = (pz * along + cz * across) * rl
  }
}
