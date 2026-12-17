// ============================================================================
// 毛发 · 质点弹簧求解核心
// ----------------------------------------------------------------------------
// 半隐式欧拉积分：形状记忆弹簧拉回静止姿态（分层刚度）、指向球心的弱重力
// 保持贴伏、分层风场扰动、分层阻尼；随后做距离约束投影与表面钳制。
// 发根（j=0）固定在球面，不参与积分。渲染缓冲由门面读取。
// ============================================================================
import { STRANDS, NODES, LAYER_UNDER } from './particles.js'
import { projectLength, clampAboveSurface } from './constraints.js'

const GRAVITY = 0.12
const DAMPING_UNDER = 9.0   // 底绒硬挺、回稳快，几乎不余摆
const DAMPING_TIP = 7.0    // 毛尖阻尼高，摆动迅速收敛
const ITERATIONS = 1

export class HairSolverCore {
  constructor(particles, wind) {
    this.p = particles
    this.wind = wind
    this._w = [0, 0, 0]
  }

  /**
   * 推进 [start, end) 区间的发丝。底绒（毛毯层）保持静止姿态不参与逐帧求解，
   * 只对毛尖层积分，从而在 4 万根发丝下仍保持较低开销。
   */
  step(dt, time, start = 0, end = STRANDS) {
    const h = Math.min(dt, 0.033)
    const p = this.p
    const { rest, normal, pos, vel, seed, stiffness, windScale, layer, surfaceR } = p
    const w = this._w

    for (let i = start; i < end; i++) {
      const n3 = i * 3
      const nx = normal[n3], ny = normal[n3 + 1], nz = normal[n3 + 2]
      const stiff = stiffness[i]
      const ws = windScale[i]
      const damping = layer[i] === LAYER_UNDER ? DAMPING_UNDER : DAMPING_TIP

      // 底绒几乎不受风：跳过风场采样（省去大部分三角函数的开销）。
      if (ws < 0.05) {
        w[0] = 0; w[1] = 0; w[2] = 0
      } else {
        // 风场每根发丝只采样一次，节点间按高度线性放大
        this.wind.sample(seed[i], time, 1, ws, w)
      }

      for (let j = 1; j < NODES; j++) {
        const o = (i * NODES + j) * 3
        const tipBias = j / (NODES - 1)

        // 形状记忆弹簧（高刚度：紧贴静止直线姿态，不弯曲）
        vel[o] += (rest[o] - pos[o]) * stiff * h
        vel[o + 1] += (rest[o + 1] - pos[o + 1]) * stiff * h
        vel[o + 2] += (rest[o + 2] - pos[o + 2]) * stiff * h

        // 弱重力：指向球心，保持贴伏
        vel[o] -= nx * GRAVITY * h
        vel[o + 1] -= ny * GRAVITY * h
        vel[o + 2] -= nz * GRAVITY * h

        // 风扰：仅在发梢轻微叠加，随风力随高度放大
        vel[o] += w[0] * tipBias * h
        vel[o + 1] += w[1] * tipBias * h
        vel[o + 2] += w[2] * tipBias * h

        // 阻尼 + 半隐式积分
        const d = Math.max(0, 1 - damping * h)
        vel[o] *= d; vel[o + 1] *= d; vel[o + 2] *= d
        pos[o] += vel[o] * h
        pos[o + 1] += vel[o + 1] * h
        pos[o + 2] += vel[o + 2] * h
      }
    }

    projectLength(pos, p.restLen, ITERATIONS, start, end)

    for (let i = start; i < end; i++) {
      const minR = surfaceR[i] + 0.005
      for (let j = 1; j < NODES; j++) {
        clampAboveSurface(pos, (i * NODES + j) * 3, minR)
      }
    }
  }
}
