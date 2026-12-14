// ============================================================================
// 毛发 · 质点弹簧求解核心
// ----------------------------------------------------------------------------
// 半隐式欧拉积分：形状记忆弹簧拉回静止姿态（分层刚度）、指向球心的弱重力
// 保持贴伏、分层风场扰动、分层阻尼；随后做距离约束投影与表面钳制。
// 发根（j=0）固定在球面，不参与积分。渲染缓冲由门面读取。
// ============================================================================
import { STRANDS, NODES, LAYER_UNDER } from './particles.js'
import { projectLength, clampAboveSurface } from './constraints.js'

const GRAVITY = 1.4
const DAMPING_UNDER = 6.2   // 底绒偏硬、回稳快
const DAMPING_TIP = 4.6    // 毛尖偏软、摆动余韵更长
const ITERATIONS = 2

export class HairSolverCore {
  constructor(particles, wind) {
    this.p = particles
    this.wind = wind
    this._w = [0, 0, 0]
  }

  step(dt, time, surfaceRadius) {
    const h = Math.min(dt, 0.033)
    const p = this.p
    const { rest, normal, pos, vel, seed, stiffness, windScale, layer } = p
    const w = this._w

    for (let i = 0; i < STRANDS; i++) {
      const n3 = i * 3
      const nx = normal[n3], ny = normal[n3 + 1], nz = normal[n3 + 2]
      const stiff = stiffness[i]
      const ws = windScale[i]
      const damping = layer[i] === LAYER_UNDER ? DAMPING_UNDER : DAMPING_TIP

      for (let j = 1; j < NODES; j++) {
        const o = (i * NODES + j) * 3
        const tipBias = j / (NODES - 1)

        this.wind.sample(seed[i], time, tipBias, ws, w)

        // 形状记忆弹簧（分层刚度）
        vel[o] += (rest[o] - pos[o]) * stiff * h
        vel[o + 1] += (rest[o + 1] - pos[o + 1]) * stiff * h
        vel[o + 2] += (rest[o + 2] - pos[o + 2]) * stiff * h

        // 弱重力：指向球心，发根贴伏
        vel[o] -= nx * GRAVITY * h
        vel[o + 1] -= ny * GRAVITY * h
        vel[o + 2] -= nz * GRAVITY * h

        // 风扰（已按分层系数与节点高度缩放）
        vel[o] += w[0] * h
        vel[o + 1] += w[1] * h
        vel[o + 2] += w[2] * h

        // 阻尼 + 半隐式积分
        const d = Math.max(0, 1 - damping * h)
        vel[o] *= d; vel[o + 1] *= d; vel[o + 2] *= d
        pos[o] += vel[o] * h
        pos[o + 1] += vel[o + 1] * h
        pos[o + 2] += vel[o + 2] * h
      }
    }

    projectLength(pos, p.restLen, ITERATIONS)

    for (let i = 0; i < STRANDS; i++) {
      for (let j = 1; j < NODES; j++) {
        clampAboveSurface(pos, (i * NODES + j) * 3, surfaceRadius)
      }
    }
  }
}
