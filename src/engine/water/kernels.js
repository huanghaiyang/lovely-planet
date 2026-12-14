// ============================================================================
// 水体 · 有限差分核函数
// ----------------------------------------------------------------------------
// 浅水方程离散化所需的邻域算子：拉普拉斯（表面曲率）、高度梯度（压力驱动）、
// 动量粘性平均、坡度（泡沫判据）与高斯落滴包络。全部为标准有限差分格式，
// 边界采用零梯度（外侧取等值）处理。
// ============================================================================

/** 五点拉普拉斯：返回高度场在 (x,y) 的曲率近似 */
export function laplacian(grid, x, y) {
  const h = grid.height
  const n = grid.n
  const i = grid.index(x, y)
  const up = y > 0 ? h[grid.index(x, y - 1)] : h[i]
  const down = y < n - 1 ? h[grid.index(x, y + 1)] : h[i]
  const left = x > 0 ? h[grid.index(x - 1, y)] : h[i]
  const right = x < n - 1 ? h[grid.index(x + 1, y)] : h[i]
  return up + down + left + right - 4 * h[i]
}

/** 高度梯度 x 方向（中心差分），正号表示向高处流动 */
export function gradientX(grid, x, y) {
  const h = grid.height
  const n = grid.n
  const left = x > 0 ? h[grid.index(x - 1, y)] : h[grid.index(x, y)]
  const right = x < n - 1 ? h[grid.index(x + 1, y)] : h[grid.index(x, y)]
  return (right - left) / (2 * grid.cell)
}

/** 高度梯度 y 方向（中心差分） */
export function gradientY(grid, x, y) {
  const h = grid.height
  const n = grid.n
  const up = y > 0 ? h[grid.index(x, y - 1)] : h[grid.index(x, y)]
  const down = y < n - 1 ? h[grid.index(x, y + 1)] : h[grid.index(x, y)]
  return (down - up) / (2 * grid.cell)
}

/** 邻域动量平均（粘性松弛），返回 [mx, my] */
export function viscosityAverage(grid, x, y) {
  const n = grid.n
  let sx = 0, sy = 0, cnt = 0
  const nb = [
    [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]
  ]
  for (const [nx, ny] of nb) {
    if (!grid.inBounds(nx, ny)) continue
    const i = grid.index(nx, ny)
    sx += grid.momX[i]
    sy += grid.momY[i]
    cnt++
  }
  return [sx / cnt, sy / cnt]
}

/** 坡度大小（用于泡沫与明暗），无单位归一化量 */
export function slopeAt(grid, x, y) {
  const gx = gradientX(grid, x, y)
  const gy = gradientY(grid, x, y)
  return Math.hypot(gx, gy)
}

/** 高斯包络落滴：向附近格点叠加一个钟形脉冲 */
export function gaussianDrop(grid, x, y, amplitude, radius = 2) {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const px = x + dx
      const py = y + dy
      if (!grid.inBounds(px, py)) continue
      const w = Math.exp(-(dx * dx + dy * dy) / (2 * (radius * 0.7) ** 2))
      grid.height[grid.index(px, py)] += amplitude * w
    }
  }
}

/** 把格点高度钳制在波浪幅值范围内 */
export function clampHeight(v, maxH) {
  if (v > maxH) return maxH
  if (v < -maxH) return -maxH
  return v
}
