// ============================================================================
// 毛发 · 簇级风动 + 弯曲求解核心
// ----------------------------------------------------------------------------
// 每个簇用两个耦合的弹簧-阻尼模态描述整簇毛发的形变：
//   1) 线性偏移 offset：整体被风推斜，加速度 = -k1·x + F_wind(切向) - c1·v
//   2) 二次弯曲 bend：发干中段滞后于发梢产生弧度，弹簧目标跟随 offset，
//      受风剪切驱动，加速度 = -k2·(b - follow·x) + F_wind·g_bend - c2·v_b
// 半隐式欧拉积分并限幅。渲染层通过顶点着色器把两个向量铺开到每根发丝：
//   p = rest + offset · (sway · f) + bend · (sway · f² · jitter)
// 发根(f=0)固定，发梢(f=1)位移最大，中段形成二次曲线弯曲。
// 不可见簇（视觉剔除后）直接冻结跳过。
// ============================================================================
import { CLUSTERS } from './particles.js'

export const MAX_SWAY = 0.050   // 线性偏移最大幅值（世界单位）
export const MAX_BEND = 0.040   // 弯曲模态最大幅值（世界单位）

const STIFFNESS = 26.0          // 偏移模态刚度
const DAMPING = 5.6             // 偏移模态阻尼
const WIND_GAIN = 0.92          // 风速 → 偏移加速度增益（风带经过处毛发明显摆动）

const BEND_STIFFNESS = 17.0     // 弯曲模态刚度（比偏移软，能拉出弧度）
const BEND_DAMPING = 4.2        // 弯曲模态阻尼
const BEND_FOLLOW = 0.55        // 弯曲目标跟随偏移的比例（发干滞后形成弯弧）
const BEND_GAIN = 0.32          // 风剪切对弯曲模态的直接驱动
const RADIAL_FACTOR = 0.08      // 径向分量只保留极小比例，主摆动沿切向

export class HairSolverCore {
  constructor(particles, wind) {
    this.p = particles
    this.wind = wind
    this.offset = new Float32Array(CLUSTERS * 3)     // 簇偏移向量（线性模态）
    this.velocity = new Float32Array(CLUSTERS * 3)   // 偏移速度
    this.bend = new Float32Array(CLUSTERS * 3)       // 簇弯曲向量（二次模态）
    this.bendVel = new Float32Array(CLUSTERS * 3)    // 弯曲速度
    this._w = [0, 0, 0]
    this._dir = [0, 0, 0]
  }

  /**
   * 推进一帧簇级风动 + 弯曲物理
   * @param {number} dt 帧间隔
   * @param {number} time 全局时间
   * @param {Uint8Array|Float32Array|null} visible 每簇可见性标记（0 表示被剔除）
   */
  step(dt, time, visible = null) {
    const h = Math.min(dt, 0.033)
    const center = this.p.center
    const { offset, velocity, bend, bendVel, wind } = this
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

      // ---- 模态 1：线性偏移 ----
      let ax = -STIFFNESS * offset[o] + fx - DAMPING * velocity[o]
      let ay = -STIFFNESS * offset[o + 1] + fy - DAMPING * velocity[o + 1]
      let az = -STIFFNESS * offset[o + 2] + fz - DAMPING * velocity[o + 2]

      let vx = velocity[o] + ax * h
      let vy = velocity[o + 1] + ay * h
      let vz = velocity[o + 2] + az * h

      let ox = offset[o] + vx * h
      let oy = offset[o + 1] + vy * h
      let oz = offset[o + 2] + vz * h

      const mag = Math.hypot(ox, oy, oz)
      if (mag > MAX_SWAY) {
        const s = MAX_SWAY / mag
        ox *= s; oy *= s; oz *= s
        vx *= 0.85; vy *= 0.85; vz *= 0.85
      }

      velocity[o] = vx; velocity[o + 1] = vy; velocity[o + 2] = vz
      offset[o] = ox; offset[o + 1] = oy; offset[o + 2] = oz

      // ---- 模态 2：弯曲（二次形变） ----
      // 弯曲弹簧把 bend 拉向 follow·offset（发干滞后于发梢的自然弯弧），
      // 同时叠加风剪切直接驱动的弯曲分量。
      const tx = BEND_FOLLOW * ox, ty = BEND_FOLLOW * oy, tz = BEND_FOLLOW * oz
      let bax = -BEND_STIFFNESS * (bend[o] - tx) + fx * BEND_GAIN - BEND_DAMPING * bendVel[o]
      let bay = -BEND_STIFFNESS * (bend[o + 1] - ty) + fy * BEND_GAIN - BEND_DAMPING * bendVel[o + 1]
      let baz = -BEND_STIFFNESS * (bend[o + 2] - tz) + fz * BEND_GAIN - BEND_DAMPING * bendVel[o + 2]

      let bvx = bendVel[o] + bax * h
      let bvy = bendVel[o + 1] + bay * h
      let bvz = bendVel[o + 2] + baz * h

      let bx = bend[o] + bvx * h
      let by = bend[o + 1] + bvy * h
      let bz = bend[o + 2] + bvz * h

      const bmag = Math.hypot(bx, by, bz)
      if (bmag > MAX_BEND) {
        const s = MAX_BEND / bmag
        bx *= s; by *= s; bz *= s
        bvx *= 0.85; bvy *= 0.85; bvz *= 0.85
      }

      bendVel[o] = bvx; bendVel[o + 1] = bvy; bendVel[o + 2] = bvz
      bend[o] = bx; bend[o + 1] = by; bend[o + 2] = bz
    }
  }
}