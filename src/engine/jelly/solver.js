// ============================================================================
// 果冻 · 软体求解核心
// ----------------------------------------------------------------------------
// 每帧：逼近目标拉伸量（黏滞平滑）→ 以静止外形为基础叠加轴向拉伸、
// 内部压力、呼吸与逐顶点柔波 → 弹簧连通约束 → 形状记忆回位防漂移。
// 物理状态在 particles.js，弹簧在 springs.js，约束在 constraints.js。
// ============================================================================
import { shapeMemory, pressureInflate, stretchAlongAxis } from './constraints.js'
import { satisfySprings } from './springs.js'

const SHAPE_STIFFNESS = 6.0

export class JellySolverCore {
  constructor(particles, springs) {
    this.p = particles
    this.springs = springs
    this.phase = Math.random() * Math.PI * 2
  }

  update(dt, t) {
    const p = this.p
    // 目标拉伸由速度决定，黏滞逼近避免瞬间跳变
    const target = Math.min(p.speed * 0.06, 0.18)
    p.stretch += (target - p.stretch) * Math.min(1, p.viscosity * dt * 4)

    const breathe = Math.sin(t * 2.2 + this.phase) * p.softness
    const pressure = p.pressure * (1 + Math.sin(t * 3.0 + this.phase) * 0.05)

    const rest = p.rest
    const pos = p.pos
    const vel = p.vel

    // 1) 轴向拉伸后的基准外形
    stretchAlongAxis(pos, rest, p.axis, p.stretch)

    // 2) 压力膨胀 + 呼吸 + 逐顶点柔波
    for (let i = 0; i < rest.length; i += 3) {
      const rl = Math.hypot(rest[i], rest[i + 1], rest[i + 2]) || 1e-6
      const wobble = Math.sin(t * 3.5 + p.phase[i / 3] + rl * 8) * 0.03 * p.softness
      const scale = pressure + breathe + wobble
      pos[i] *= scale
      pos[i + 1] *= scale
      pos[i + 2] *= scale
    }

    // 3) 弹簧连通约束（两轮）
    satisfySprings(pos, this.springs, 0.8)
    satisfySprings(pos, this.springs, 0.6)

    // 4) 形状记忆回位，抑制长期漂移
    shapeMemory(pos, rest, vel, SHAPE_STIFFNESS, dt)
    for (let i = 0; i < vel.length; i += 3) {
      pos[i] += vel[i] * dt
      pos[i + 1] += vel[i + 1] * dt
      pos[i + 2] += vel[i + 2] * dt
      const d = Math.max(0, 1 - p.viscosity * dt * 3)
      vel[i] *= d; vel[i + 1] *= d; vel[i + 2] *= d
    }
  }
}
