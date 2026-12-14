// ============================================================================
// 果冻软体（可变形软壳 + 质点记忆压力模型）
// ----------------------------------------------------------------------------
// 半透明高光泽软体材质；表面顶点按"静止形状记忆 + 内部压力 + 速度轴向
// 挤压拉伸 + 呼吸波动"逐帧形变，并重算法线。相比整体缩放，形变落在
// 网格顶点上，受压一侧扁、运动方向一侧被拉长，边缘带柔波。
// 不做完整有限元求解；保留 softness / pressure / viscosity 扩展接口。
// ============================================================================
import * as THREE from 'three'

export class JellyBody {
  /**
   * @param {number} radius 软体半径（世界单位）
   * @param {number} color  体色
   * @param {object} opts { emissive, emissiveIntensity, softness, pressure, viscosity }
   */
  constructor(radius, color, opts = {}) {
    this.radius = radius
    this.softness = opts.softness ?? 0.06
    this.pressure = opts.pressure ?? 1.0
    this.viscosity = opts.viscosity ?? 0.9
    this.phase = Math.random() * Math.PI * 2
    this.speed = 0
    this._vel = new THREE.Vector3()
    this._axis = new THREE.Vector3(0, 1, 0)
    this._stretch = 0

    this.group = new THREE.Group()

    const geo = new THREE.SphereGeometry(radius, 24, 18)
    this.material = new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.22,
      metalness: 0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.25,
      sheen: 0.6,
      sheenRoughness: 0.5,
      transparent: true,
      opacity: 0.94,
      emissive: opts.emissive ?? color,
      emissiveIntensity: opts.emissiveIntensity ?? 0.12
    })
    this.mesh = new THREE.Mesh(geo, this.material)
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.group.add(this.mesh)

    // 静止顶点（局部）与逐顶点相位，作为形状记忆基准
    this._rest = geo.attributes.position.array.slice()
    this._phase = new Float32Array(geo.attributes.position.count)
    for (let i = 0; i < this._phase.length; i++) this._phase[i] = Math.random() * Math.PI * 2

    // 内部高光核，增加果冻通透感
    this.core = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.6, 16, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false
      })
    )
    this.group.add(this.core)
  }

  /** 由物理速度驱动软体形变 */
  setVelocity(vx, vy, vz) {
    this._vel.set(vx, vy, vz)
    this.speed = this._vel.length()
    if (this.speed > 1e-4) this._axis.copy(this._vel).normalize()
  }

  update(dt, t) {
    // 目标拉伸量：速度越大越沿运动方向拉长、垂直方向收扁；平滑逼近以带黏滞感
    const target = Math.min(this.speed * 0.06, 0.18)
    this._stretch += (target - this._stretch) * Math.min(1, this.viscosity * dt * 4)
    const stretch = this._stretch

    const breathe = Math.sin(t * 2.2 + this.phase) * this.softness
    const pressure = this.pressure * (1 + Math.sin(t * 3.0 + this.phase) * 0.05)
    const pos = this.mesh.geometry.attributes.position.array
    const rest = this._rest
    const axis = this._axis

    const ax = axis.x, ay = axis.y, az = axis.z
    const along = 1 + stretch
    const across = 1 - stretch * 0.6

    for (let i = 0; i < this._phase.length; i++) {
      const o = i * 3
      const rx = rest[o], ry = rest[o + 1], rz = rest[o + 2]
      const rLen = Math.hypot(rx, ry, rz) || 1e-6
      const nx = rx / rLen, ny = ry / rLen, nz = rz / rLen

      // 轴向分解：平行运动轴拉长，垂直方向收扁
      const proj = nx * ax + ny * ay + nz * az
      const px = ax * proj, py = ay * proj, pz = az * proj
      const cx = nx - px, cy = ny - py, cz = nz - pz

      // 呼吸 + 逐顶点柔波（越靠边缘起伏越明显）
      const wobble = Math.sin(t * 3.5 + this._phase[i] + rLen * 8) * 0.03 * this.softness
      const scale = pressure + breathe + wobble

      pos[o] = (px * along + cx * across) * rLen * scale
      pos[o + 1] = (py * along + cy * across) * rLen * scale
      pos[o + 2] = (pz * along + cz * across) * rLen * scale
    }

    this.mesh.geometry.attributes.position.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()

    // 软体内部高光随压力轻微脉动
    this.core.scale.setScalar(pressure * (1 + Math.sin(t * 3 + this.phase) * 0.05))
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.core.geometry.dispose()
    this.core.material.dispose()
  }
}
