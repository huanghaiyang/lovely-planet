// ============================================================================
// 毛发 · 质点弹簧求解核心
// ----------------------------------------------------------------------------
// 半隐式欧拉积分：形状记忆弹簧拉回静止姿态、指向球心的弱重力保持贴伏、
// 风场扰动、阻尼；随后做距离约束投影与表面钳制。渲染缓冲由门面读取。
// ============================================================================
import { STRANDS, NODES } from './particles.js'
import { projectLength, clampAboveSurface } from './constraints.js'

const STIFFNESS = 30.0
const GRAVITY = 1.4
const DAMPING = 5.2
const ITERATIONS = 2

export class HairSolverCore {
  constructor(particles, wind) {
    this.p = particles
    this.wind = wind
  }

  step(dt, time, surfaceRadius) {
    const h = Math.min(dt, 0.033)
    const p = this.p
    const { rest, normal, pos, vel, seed } = p

    for (let i = 0; i < STRANDS; i++) {
      const n3 = i * 3
      const nx = normal[n3], ny = normal[n3 + 1], nz = normal[n3 + 2]

      for (let j = 1; j < NODES; j++) {
        const o = (i * NODES + j) * 3
        const tipBias = j / (NODES - 1)
        const w = this.wind.sample(seed[i], time, tipBias)

        // 形状记忆弹簧
        vel[o] += (rest[o] - pos[o]) * STIFFNESS * h
        vel[o + 1] += (rest[o + 1] - pos[o + 1]) * STIFFNESS * h
        vel[o + 2] += (rest[o + 2] - pos[o + 2]) * STIFFNESS * h

        // 弱重力：指向球心
        vel[o] -= nx * GRAVITY * h
        vel[o + 1] -= ny * GRAVITY * h
        vel[o + 2] -= nz * GRAVITY * h

        // 风扰
        vel[o] += w[0] * h
        vel[o + 1] += w[1] * h
        vel[o + 2] += w[2] * h

        // 阻尼 + 积分
        const d = Math.max(0, 1 - DAMPING * h)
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
