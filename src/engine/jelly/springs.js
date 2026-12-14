// ============================================================================
// 果冻 · 结构弹簧
// ----------------------------------------------------------------------------
// 从球体网格三角形边提取结构弹簧连接，记录每条边的静止长度。弹簧求解
// 时把相邻质点的距离拉回静止长度，维持软体网格的连通与大致外形。
// ============================================================================

/**
 * 提取网格边作为弹簧
 * @param {THREE.BufferGeometry} geometry
 * @param {Float32Array} rest 静止位置
 * @returns {{a:number,b:number,len:number}[]}
 */
export function buildSprings(geometry, rest) {
  const index = geometry.index ? geometry.index.array : null
  const springs = []
  const seen = new Set()

  const addEdge = (a, b) => {
    if (a === b) return
    const key = a < b ? `${a}_${b}` : `${b}_${a}`
    if (seen.has(key)) return
    seen.add(key)
    const ax = rest[a * 3], ay = rest[a * 3 + 1], az = rest[a * 3 + 2]
    const bx = rest[b * 3], by = rest[b * 3 + 1], bz = rest[b * 3 + 2]
    const len = Math.hypot(bx - ax, by - ay, bz - az)
    springs.push({ a, b, len })
  }

  if (index) {
    for (let i = 0; i < index.length; i += 3) {
      addEdge(index[i], index[i + 1])
      addEdge(index[i + 1], index[i + 2])
      addEdge(index[i + 2], index[i])
    }
  }
  return springs
}

/**
 * 弹簧长度约束投影
 * @param {Float32Array} pos
 * @param {Array} springs
 * @param {number} relaxation
 */
export function satisfySprings(pos, springs, relaxation = 0.8) {
  for (const s of springs) {
    const ao = s.a * 3, bo = s.b * 3
    const dx = pos[bo] - pos[ao]
    const dy = pos[bo + 1] - pos[ao + 1]
    const dz = pos[bo + 2] - pos[ao + 2]
    const dist = Math.hypot(dx, dy, dz) || 1e-6
    const diff = ((dist - s.len) / dist) * relaxation * 0.5
    pos[ao] += dx * diff; pos[ao + 1] += dy * diff; pos[ao + 2] += dz * diff
    pos[bo] -= dx * diff; pos[bo + 1] -= dy * diff; pos[bo + 2] -= dz * diff
  }
}
