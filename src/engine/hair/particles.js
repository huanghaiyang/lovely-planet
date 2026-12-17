// ============================================================================
// 毛发 · 质点布局与静态姿态（双层绒面）
// ----------------------------------------------------------------------------
// 每根发丝 NODES 个质点：发根固定在球面，其余质点沿静止方向排布。
// 分为两层：UNDER 短密底绒（贴伏、偏硬、填充轮廓），TIP 细长毛尖
// （柔软、受风飘动、提亮发梢）。本模块负责数组分配、斐波那契球面布点、
// 静止姿态、节长与分层元数据；动态积分在 solver.js，约束在 constraints.js。
// ============================================================================

export const NODES = 4

// 底绒：密实毛毯底层，短、直、几乎不受风，把球面铺满
export const UNDER_STRANDS = 85000
// 毛尖：蒲公英式的细长外层绒毛，向外放射并提亮发梢
export const TIP_STRANDS = 15000
export const STRANDS = UNDER_STRANDS + TIP_STRANDS

// 层标识
export const LAYER_UNDER = 0
export const LAYER_TIP = 1

function fibonacciDir(i, n) {
  const phi = Math.acos(1 - 2 * (i + 0.5) / n)
  const theta = Math.PI * (1 + Math.sqrt(5)) * i
  return [
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    Math.sin(phi) * Math.sin(theta)
  ]
}

export class HairParticles {
  constructor() {
    this.root = new Float32Array(STRANDS * 3)
    this.normal = new Float32Array(STRANDS * 3)
    // 每根发丝根部的绒面半径：表面钳制用它做廉价比较，避免每节点重算 surfaceRadius
    this.surfaceR = new Float32Array(STRANDS)
    this.rest = new Float32Array(STRANDS * NODES * 3)
    this.restLen = new Float32Array(STRANDS * (NODES - 1))
    this.seed = new Float32Array(STRANDS)
    this.len = new Float32Array(STRANDS)
    this.baseCol = new Float32Array(STRANDS * 3)

    // 分层元数据
    this.layer = new Uint8Array(STRANDS)
    this.stiffness = new Float32Array(STRANDS) // 形状记忆刚度系数
    this.windScale = new Float32Array(STRANDS)  // 受风系数

    this.pos = new Float32Array(STRANDS * NODES * 3)
    this.vel = new Float32Array(STRANDS * NODES * 3)
  }

  /**
   * 在球面上布点并生成静止姿态
   * @param {(dir:number[])=>number} surfaceRadius
   * @param {(dir:number[])=>number[]} surfaceColor
   */
  seedSurface(surfaceRadius, surfaceColor) {
    const up = [0, 1, 0]

    // 先布底绒，再布毛尖；两套方向都用斐波那契序列并叠加相位错开
    this._seedLayer(0, UNDER_STRANDS, LAYER_UNDER, surfaceRadius, surfaceColor, 0)
    this._seedLayer(UNDER_STRANDS, TIP_STRANDS, LAYER_TIP, surfaceRadius, surfaceColor, Math.PI)
  }

  _seedLayer(start, count, layer, surfaceRadius, surfaceColor, phaseOffset) {
    const up = [0, 1, 0]
    for (let k = 0; k < count; k++) {
      const i = start + k
      const d = fibonacciDir(k + 0.5, count)
      const n = [
        d[0] + (Math.random() - 0.5) * 0.06,
        d[1] + (Math.random() - 0.5) * 0.06,
        d[2] + (Math.random() - 0.5) * 0.06
      ]
      const nl = Math.hypot(n[0], n[1], n[2]) || 1
      n[0] /= nl; n[1] /= nl; n[2] /= nl

      const r = surfaceRadius(n)
      const ro = i * 3
      const rootR = r + 0.002
      this.surfaceR[i] = r
      this.normal[ro] = n[0]; this.normal[ro + 1] = n[1]; this.normal[ro + 2] = n[2]
      this.seed[i] = phaseOffset + Math.random() * Math.PI * 2

      // 切向基
      let t1 = [n[1] * up[2] - n[2] * up[1], n[2] * up[0] - n[0] * up[2], n[0] * up[1] - n[1] * up[0]]
      const t1l = Math.hypot(t1[0], t1[1], t1[2])
      if (t1l < 1e-6) t1 = [1, 0, 0]; else t1 = [t1[0] / t1l, t1[1] / t1l, t1[2] / t1l]
      const t2 = [
        n[1] * t1[2] - n[2] * t1[1],
        n[2] * t1[0] - n[0] * t1[2],
        n[0] * t1[1] - n[1] * t1[0]
      ]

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

      let len, stiffness, windScale
      if (layer === LAYER_UNDER) {
        // 底绒（毛毯层）：极密、短、直、硬，几乎不受风
        len = 0.020 + Math.random() * 0.016
        stiffness = 70.0
        windScale = 0.03
      } else {
        // 毛尖（蒲公英绒毛层）：更长、向外放射蓬松，仅极轻微摆动
        len = 0.070 + Math.random() * 0.075
        stiffness = 46.0
        windScale = 0.14
      }
      this.layer[i] = layer
      this.len[i] = len
      this.stiffness[i] = stiffness
      this.windScale[i] = windScale

      const segLen = len / (NODES - 1)

      for (let j = 0; j < NODES; j++) {
        const o = (i * NODES + j) * 3
        const f = j / (NODES - 1)
        // 直线姿态：沿方向均匀排布，不做外展或下垂弯曲
        this.rest[o] = n[0] * rootR + dir[0] * len * f
        this.rest[o + 1] = n[1] * rootR + dir[1] * len * f
        this.rest[o + 2] = n[2] * rootR + dir[2] * len * f
        this.pos[o] = this.rest[o]
        this.pos[o + 1] = this.rest[o + 1]
        this.pos[o + 2] = this.rest[o + 2]
        if (j > 0) this.restLen[i * (NODES - 1) + j - 1] = segLen
      }

      const base = surfaceColor(n)
      this.baseCol[ro] = base[0]; this.baseCol[ro + 1] = base[1]; this.baseCol[ro + 2] = base[2]
    }
  }
}
