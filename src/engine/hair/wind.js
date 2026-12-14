// ============================================================================
// 毛发 · 风场
// ----------------------------------------------------------------------------
// 基础风向量之上叠加两组低频阵风与小幅湍流扰动。越靠近发丝尖端受风越大；
// 底绒受风系数低（贴伏），毛尖受风系数高（轻摆）。所有量在采样时按
// windScale 缩放，避免在求解循环里重复构造对象。
// ============================================================================

export class HairWind {
  constructor() {
    this.base = [0, 0, 0]
  }

  setBase(x, y, z) {
    this.base[0] = x; this.base[1] = y; this.base[2] = z
  }

  /**
   * 采样某根发丝在某一节点高度的风向量，写入 out 复用数组，避免逐节点分配。
   * @param {number} seed 发丝随机种子
   * @param {number} time 全局时间
   * @param {number} tipBias 0 发根 ~ 1 发梢
   * @param {number} windScale 分层受风系数（底绒小、毛尖大）
   * @param {number[]} out 复用输出向量
   */
  sample(seed, time, tipBias, windScale, out) {
    // 两组低频阵风错开相位；整体幅度压到很低，绒毛以直立为主、只留微动。
    const gustA = 0.06 + Math.sin(time * 2.1 + seed) * 0.04
    const gustB = 0.04 + Math.sin(time * 1.1 + seed * 1.7) * 0.03
    const tx = Math.sin(time * 1.7 + seed) * 0.03
    const ty = Math.sin(time * 1.3 + seed * 2) * 0.025
    const tz = Math.cos(time * 1.5 + seed) * 0.03
    const b = this.base
    // 发梢受风权重由 tipBias 控制，再叠加分层 windScale
    const amp = (gustA + gustB) * tipBias * windScale
    out[0] = (b[0] * windScale + tx) * amp
    out[1] = (b[1] * windScale + ty) * amp
    out[2] = (b[2] * windScale + tz) * amp
  }
}
