// ============================================================================
// 毛发 · 质点布局与静态姿态（按簇组织的双层绒面）
// ----------------------------------------------------------------------------
// 球面被划分为 CLUSTERS 个簇（斐波那契球面布点），每簇内包含固定数量的
// 底绒与毛尖发丝，发丝索引按簇连续排列，便于按簇求解与视觉剔除。
// 每根发丝 NODES 个质点：发根固定在球面，其余质点沿直线静止方向排布。
// 静态姿态一次性写入渲染缓冲；逐帧的风动由簇级物理解算统一偏移顶点。
// ============================================================================

export const NODES = 4

// 簇划分：250 簇 ×（340 底绒 + 60 毛尖）= 100000 根发丝
export const CLUSTERS = 250
export const UNDER_PER_CLUSTER = 340
export const TIP_PER_CLUSTER = 60
export const UNDER_STRANDS = CLUSTERS * UNDER_PER_CLUSTER // 85000
export const TIP_STRANDS = CLUSTERS * TIP_PER_CLUSTER     // 15000
export const STRANDS = UNDER_STRANDS + TIP_STRANDS        // 100000

// 层标识
export const LAYER_UNDER = 0
export const LAYER_TIP = 1

// 簇角半径（斐波那契相邻簇间距约 0.22 rad，略小以便无缝衔接）
const CLUSTER_SPREAD = 0.20

function fibonacciDir(i, n) {
  const phi = Math.acos(1 - 2 * (i + 0.5) / n)
  const theta = Math.PI * (1 + Math.sqrt(5)) * i
  return [
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    Math.sin(phi) * Math.sin(theta)
  ]
}

function tangentBasis(n) {
  const up = [0, 1, 0]
  let t1 = [n[1] * up[2] - n[2] * up[1], n[2] * up[0] - n[0] * up[2], n[0] * up[1] - n[1] * up[0]]
  const l = Math.hypot(t1[0], t1[1], t1[2])
  if (l < 1e-6) t1 = [1, 0, 0]
  else { t1[0] /= l; t1[1] /= l; t1[2] /= l }
  const t2 = [
    n[1] * t1[2] - n[2] * t1[1],
    n[2] * t1[0] - n[0] * t1[2],
    n[0] * t1[1] - n[1] * t1[0]
  ]
  return [t1, t2]
}

export class HairParticles {
  constructor() {
    // 簇中心（单位方向，局部球面坐标）与中心处绒面半径
    this.center = new Float32Array(CLUSTERS * 3)
    this.clusterR = new Float32Array(CLUSTERS)

    // 发丝静态数据
    this.rest = new Float32Array(STRANDS * NODES * 3)
    this.restLen = new Float32Array(STRANDS * (NODES - 1))
    this.len = new Float32Array(STRANDS)
    this.seed = new Float32Array(STRANDS)
    this.baseCol = new Float32Array(STRANDS * 3)
    this.layer = new Uint8Array(STRANDS)
    // 每根发丝的受风摆幅系数（底绒小、毛尖大）
    this.sway = new Float32Array(STRANDS)
  }

  clusterOf(i) {
    if (i < UNDER_STRANDS) return Math.floor(i / UNDER_PER_CLUSTER)
    return Math.floor((i - UNDER_STRANDS) / TIP_PER_CLUSTER)
  }

  /**
   * 在球面上按簇布点并生成直线静止姿态
   * @param {(dir:number[])=>number} surfaceRadius
   * @param {(dir:number[])=>number[]} surfaceColor
   */
  seedSurface(surfaceRadius, surfaceColor) {
    for (let c = 0; c < CLUSTERS; c++) {
      const cd = fibonacciDir(c + 0.5, CLUSTERS)
      this.center[c * 3] = cd[0]
      this.center[c * 3 + 1] = cd[1]
      this.center[c * 3 + 2] = cd[2]
      this.clusterR[c] = surfaceRadius(cd)
    }

    for (let c = 0; c < CLUSTERS; c++) {
      const cd = [this.center[c * 3], this.center[c * 3 + 1], this.center[c * 3 + 2]]
      const [ct1, ct2] = tangentBasis(cd)

      // 底绒：簇内均匀散点，极短、直、硬，铺成毛毯
      for (let k = 0; k < UNDER_PER_CLUSTER; k++) {
        const i = c * UNDER_PER_CLUSTER + k
        this._seedStrand(i, c, cd, ct1, ct2, LAYER_UNDER, surfaceRadius, surfaceColor)
      }

      // 毛尖：簇内更外扩的散点，细长、向外放射成蒲公英绒毛
      for (let k = 0; k < TIP_PER_CLUSTER; k++) {
        const i = UNDER_STRANDS + c * TIP_PER_CLUSTER + k
        this._seedStrand(i, c, cd, ct1, ct2, LAYER_TIP, surfaceRadius, surfaceColor)
      }
    }
  }

  _seedStrand(i, c, cd, ct1, ct2, layer, surfaceRadius, surfaceColor) {
    const ang = Math.random() * Math.PI * 2
    const spread = layer === LAYER_UNDER ? CLUSTER_SPREAD * 0.92 : CLUSTER_SPREAD
    const rad = Math.sqrt(Math.random()) * spread
    const ca = Math.cos(ang) * rad, sa = Math.sin(ang) * rad
    let n = [
      cd[0] + ct1[0] * ca + ct2[0] * sa,
      cd[1] + ct1[1] * ca + ct2[1] * sa,
      cd[2] + ct1[2] * ca + ct2[2] * sa
    ]
    const nl = Math.hypot(n[0], n[1], n[2]) || 1
    n = [n[0] / nl, n[1] / nl, n[2] / nl]

    const r = surfaceRadius(n)
    const rootR = r + 0.002
    this.seed[i] = Math.random() * Math.PI * 2

    // 每根发丝自身切向基，用于给毛干一点随机倾斜
    const [t1, t2] = tangentBasis(n)
    const rx = (Math.random() - 0.5) * 2
    const ry = (Math.random() - 0.5) * 2
    const tilt = layer === LAYER_UNDER ? 0.24 : 0.52
    const dir = [
      n[0] + t1[0] * rx * tilt + t2[0] * ry * tilt,
      n[1] + t1[1] * rx * tilt + t2[1] * ry * tilt,
      n[2] + t1[2] * rx * tilt + t2[2] * ry * tilt
    ]
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1
    dir[0] /= dl; dir[1] /= dl; dir[2] /= dl

    let len
    if (layer === LAYER_UNDER) {
      len = 0.020 + Math.random() * 0.016
      this.sway[i] = 0.20 + Math.random() * 0.12
    } else {
      len = 0.070 + Math.random() * 0.075
      this.sway[i] = 0.80 + Math.random() * 0.35
    }
    this.layer[i] = layer
    this.len[i] = len

    const segLen = len / (NODES - 1)
    for (let j = 0; j < NODES; j++) {
      const o = (i * NODES + j) * 3
      const f = j / (NODES - 1)
      this.rest[o] = n[0] * rootR + dir[0] * len * f
      this.rest[o + 1] = n[1] * rootR + dir[1] * len * f
      this.rest[o + 2] = n[2] * rootR + dir[2] * len * f
      if (j > 0) this.restLen[i * (NODES - 1) + j - 1] = segLen
    }

    const base = surfaceColor(n)
    const ro = i * 3
    this.baseCol[ro] = base[0]
    this.baseCol[ro + 1] = base[1]
    this.baseCol[ro + 2] = base[2]
  }
}