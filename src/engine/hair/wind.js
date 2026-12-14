// ============================================================================
// 毛发 · 风场
// ----------------------------------------------------------------------------
// 基础风向量之上叠加逐发丝的阵风（低频摆动）与小幅湍流扰动。越靠近发丝
// 尖端受风影响越大，使发梢有轻柔飘动而发根保持贴伏。
// ============================================================================

export class HairWind {
  constructor() {
    this.base = [0, 0, 0]
  }

  setBase(x, y, z) {
    this.base[0] = x; this.base[1] = y; this.base[2] = z
  }

  /**
   * 采样某根发丝在某一节点高度的风向量
   * @param {number} seed 发丝随机种子
   * @param {number} time 全局时间
   * @param {number} tipBias 0 发根 ~ 1 发梢
   * @returns {number[]} 风向量
   */
  sample(seed, time, tipBias) {
    const gust = 0.35 + Math.sin(time * 2.1 + seed) * 0.25
    const tx = Math.sin(time * 1.7 + seed) * 0.12
    const ty = Math.sin(time * 1.3 + seed * 2) * 0.10
    const tz = Math.cos(time * 1.5 + seed) * 0.12
    const b = this.base
    return [
      (b[0] + tx) * gust * tipBias,
      (b[1] + ty) * gust * tipBias,
      (b[2] + tz) * gust * tipBias
    ]
  }
}
