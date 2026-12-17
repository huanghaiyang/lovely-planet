// ============================================================================
// 毛发 · 簇级风动求解核心
// ----------------------------------------------------------------------------
// 把球面毛发划分为 CLUSTERS 个簇，每个簇用一个弹簧-阻尼质点表示整体偏移：
//   加速度 = -k·offset + F_wind(切向) - c·velocity
// 半隐式欧拉积分，偏移量限幅后由渲染层通过顶点属性按发丝高度/摆幅系数
// 铺开到簇内每根发丝——发根固定、发梢沿直线摆动，不弯曲、不需逐根求解。
// 不可见的簇（视觉剔除后）直接冻结跳过，进一步降低开销。
// ============================================================================
import { CLUSTERS } from './particles.js'

export const MAX_SWAY = 0.050   // 簇偏移最大幅值（世界单位）
const STIFFNESS = 26.0          // 形状记忆弹簧刚度
const DAMPING = 5.6             // 阻尼：风停后快速回稳，不余摆
const WIND_GAIN = 0.78          // 风速 → 加速度增益
const RADIAL_FACTOR = 0.08      // 径向分量只保留极小比例，主摆动沿切向

export class HairSolverCore {
  constructor(particles, wind) {
    this.p = particles
    this.wind = wind
    this.offset = new Float32Array(CLUSTERS * 3)   // 簇偏移向量
    this.velocity = new Float32Array(CLUSTERS * 3) // 簇速度
    this._w = [0, 0, 0]
    this._dir = [0, 0, 0]
  }

  /**
   * 推进一帧簇级风动物理
   * @param {number} dt 帧间隔
   * @param {number} time 全局时间
   * @param {Uint8Array|Float32Array|null} visible 每簇可见性标记（0 表示被剔除）
   */
  step(dt, time, visible = null) {
    const h = Math.min(dt, 0.033)
    const center = this.p.center
    const { offset, velocity, wind } = this
    const w = this._w
    const d = this._dir

    for (let ci = 0; ci < CLUSTERS; ci++) {
      if (visible && !visible[ci]) continue

      const o = ci * 3
      d[0] = center[o]; d[1] = center[o + 1]; d[2] = center[o + 2]

      // 簇中心方向采样风速
      wind.sample(d, time, w)

      // 风拆成切向 + 径向：主摆动沿球面切向，径向仅保留极小比例
      const wr = d[0] * w[0] + d[1] * w[1] + d[2] * w[2]
      const fx = (w[0] - d[0] * wr + d[0] * wr * RADIAL_FACTOR) * WIND_GAIN
      const fy = (w[1] - d[1] * wr + d[1] * wr * RADIAL_FACTOR) * WIND_GAIN
      const fz = (w[2] - d[2] * wr + d[2] * wr * RADIAL_FACTOR) * WIND_GAIN

      // 弹簧回位 + 阻尼
      let ax = -STIFFNESS * offset[o] + fx - DAMPING * velocity[o]
      let ay = -STIFFNESS * offset[o + 1] + fy - DAMPING * velocity[o + 1]
      let az = -STIFFNESS * offset[o + 2] + fz - DAMPING * velocity[o + 2]

      // 半隐式欧拉
      let vx = velocity[o] + ax * h
      let vy = velocity[o + 1] + ay * h
      let vz = velocity[o + 2] + az * h

      let ox = offset[o] + vx * h
      let oy = offset[o + 1] + vy * h
      let oz = offset[o + 2] + vz * h

      // 限幅：超过最大摆幅时按比例缩回并放缓径向速度
      const mag = Math.hypot(ox, oy, oz)
      if (mag > MAX_SWAY) {
        const s = MAX_SWAY / mag
        ox *= s; oy *= s; oz *= s
        vx *= 0.85; vy *= 0.85; vz *= 0.85
      }

      velocity[o] = vx; velocity[o + 1] = vy; velocity[o + 2] = vz
      offset[o] = ox; offset[o + 1] = oy; offset[o + 2] = oz
    }
  }
}