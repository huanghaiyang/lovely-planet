// ============================================================================
// 水体 · 二维网格存储
// ----------------------------------------------------------------------------
// 浅水方程的高度场 h 与水平动量场 (mx, my) 都落在同一方形网格上。本模块
// 只负责存储、索引、边界取样与批量清零，不包含物理计算，物理步骤在
// solver.js 中完成。
// ============================================================================

export class WaterGrid {
  /**
   * @param {number} n 网格边长（格点数，n×n）
   * @param {number} size 世界边长（用于把格点坐标换算成世界距离）
   */
  constructor(n, size) {
    this.n = n
    this.size = size
    this.cell = size / (n - 1)
    const cells = n * n
    this.height = new Float32Array(cells)
    this.momX = new Float32Array(cells)
    this.momY = new Float32Array(cells)
    this.prevHeight = new Float32Array(cells)
  }

  /** 行优先索引 */
  index(x, y) {
    return y * this.n + x
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.n && y < this.n
  }

  heightAt(x, y) {
    if (!this.inBounds(x, y)) return 0
    return this.height[this.index(x, y)]
  }

  momXAt(x, y) {
    if (!this.inBounds(x, y)) return 0
    return this.momX[this.index(x, y)]
  }

  momYAt(x, y) {
    if (!this.inBounds(x, y)) return 0
    return this.momY[this.index(x, y)]
  }

  /** 保存上一帧高度，用于显式格式的速度回推 */
  snapshot() {
    this.prevHeight.set(this.height)
  }

  reset() {
    this.height.fill(0)
    this.momX.fill(0)
    this.momY.fill(0)
    this.prevHeight.fill(0)
  }

  /** 网格总格点数 */
  get count() {
    return this.n * this.n
  }
}
