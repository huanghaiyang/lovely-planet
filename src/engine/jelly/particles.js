// ============================================================================
// 果冻 · 质点网格状态
// ----------------------------------------------------------------------------
// 球体网格的每个顶点视为软体质点：保存静止位置（形状记忆基准）、当前
// 位置与速度、逐顶点相位、内部压力与运动轴向。弹簧连接在 springs.js
// 建立，约束投影在 constraints.js。
// ============================================================================

export class JellyParticles {
  /**
   * @param {THREE.BufferGeometry} geometry 球体网格
   * @param {object} opts { pressure, softness, viscosity }
   */
  constructor(geometry, opts = {}) {
    const attr = geometry.attributes.position
    this.count = attr.count
    this.rest = attr.array.slice()
    this.pos = attr.array.slice()
    this.vel = new Float32Array(this.count * 3)
    this.phase = new Float32Array(this.count)
    for (let i = 0; i < this.count; i++) this.phase[i] = Math.random() * Math.PI * 2

    this.pressure = opts.pressure ?? 1.0
    this.softness = opts.softness ?? 0.06
    this.viscosity = opts.viscosity ?? 0.9
    this.axis = [0, 1, 0]
    this.stretch = 0
    this.speed = 0
  }

  setVelocity(vx, vy, vz) {
    this.speed = Math.hypot(vx, vy, vz)
    if (this.speed > 1e-4) {
      const l = this.speed
      this.axis[0] = vx / l; this.axis[1] = vy / l; this.axis[2] = vz / l
    }
  }

  resetToRest() {
    this.pos.set(this.rest)
    this.vel.fill(0)
  }
}
