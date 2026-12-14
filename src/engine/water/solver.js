// ============================================================================
// 水体 · 浅水方程求解核心
// ----------------------------------------------------------------------------
// 在 WaterGrid 上求解二维浅水方程的离散形式：
//   连续性：  dh/dt = -∇·q
//   动量：    dq/dt = -g·∇h - μ·q + ν·(q̅ - q)
// 其中 q = (mx, my) 为高度加权水平动量，g 为表面恢复力，μ 为线性阻尼，
// ν 为邻域粘性松弛。求解与渲染解耦，本模块只更新物理场。
// ============================================================================
import {
  gradientX, gradientY, viscosityAverage, gaussianDrop, clampHeight
} from './kernels.js'

export class WaterSolverCore {
  /**
   * @param {import('./grid.js').WaterGrid} grid
   * @param {object} params { gravity, drag, viscosity, continuity, maxHeight }
   */
  constructor(grid, params = {}) {
    this.grid = grid
    this.gravity = params.gravity ?? 1.4
    this.drag = params.drag ?? 0.55
    this.viscosity = params.viscosity ?? 0.12
    this.continuity = params.continuity ?? 0.6
    this.maxHeight = params.maxHeight ?? 0.05
    this.sources = []
    this.time = 0
  }

  /** 注册一个持续波源：格点位置 + 振幅 + 频率 + 相位 */
  addSource(x, y, amp, freq, phase = 0) {
    this.sources.push({ x, y, amp, freq, phase })
  }

  drop(x, y, amplitude) {
    gaussianDrop(this.grid, x, y, amplitude)
  }

  /** 推进一个物理步 */
  step(dt, t) {
    this.time += dt
    const g = this.grid
    const n = g.n

    // 1) 动量更新：压力梯度 + 阻尼 + 粘性松弛
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = g.index(x, y)
        const gx = gradientX(g, x, y)
        const gy = gradientY(g, x, y)
        const [avx, avy] = viscosityAverage(g, x, y)

        g.momX[i] += (-this.gravity * gx - this.drag * g.momX[i] +
          this.viscosity * (avx - g.momX[i])) * dt
        g.momY[i] += (-this.gravity * gy - this.drag * g.momY[i] +
          this.viscosity * (avy - g.momY[i])) * dt
      }
    }

    // 2) 连续性：高度随动量散度变化
    for (let y = 1; y < n - 1; y++) {
      for (let x = 1; x < n - 1; x++) {
        const i = g.index(x, y)
        const div =
          (g.momX[g.index(x + 1, y)] - g.momX[g.index(x - 1, y)] +
            g.momY[g.index(x, y + 1)] - g.momY[g.index(x, y - 1)]) / (2 * g.cell)
        g.height[i] = clampHeight(g.height[i] - this.continuity * div * dt, this.maxHeight)
      }
    }

    // 3) 持续波源的轻微起伏
    for (const s of this.sources) {
      const wave = Math.sin(this.time * s.freq * Math.PI * 2 + s.phase) * s.amp * 0.5
      gaussianDrop(g, s.x, s.y, wave * dt * 2)
    }
  }

  /** 当前平均高度（供诊断/调试） */
  meanHeight() {
    const h = this.grid.height
    let sum = 0
    for (let i = 0; i < h.length; i++) sum += h[i]
    return sum / h.length
  }
}
