// ============================================================================
// 软体果冻 · 渲染门面
// ----------------------------------------------------------------------------
// 持有质点网格、结构弹簧与软体求解核心；每帧把求解结果写回网格顶点并重算
// 法线，内部高光核随压力脉动。公共接口不变：group / setVelocity /
// update / dispose。质点见 particles.js，弹簧见 springs.js，
// 约束见 constraints.js，求解见 solver.js。
// ============================================================================
import * as THREE from 'three'
import { JellyParticles } from './particles.js'
import { buildSprings } from './springs.js'
import { JellySolverCore } from './solver.js'

export class JellyBody {
  /**
   * @param {number} radius 软体半径（世界单位）
   * @param {number} color 体色
   * @param {object} opts { emissive, emissiveIntensity, softness, pressure, viscosity }
   */
  constructor(radius, color, opts = {}) {
    this.radius = radius
    this.softness = opts.softness ?? 0.06
    this.pressure = opts.pressure ?? 1.0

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

    this.particles = new JellyParticles(geo, {
      pressure: this.pressure, softness: this.softness, viscosity: opts.viscosity ?? 0.9
    })
    this.springs = buildSprings(geo, this.particles.rest)
    this.solver = new JellySolverCore(this.particles, this.springs)

    // 内部高光核，增加果冻通透感
    this.core = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.6, 16, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false
      })
    )
    this.group.add(this.core)
  }

  setVelocity(vx, vy, vz) {
    this.particles.setVelocity(vx, vy, vz)
  }

  update(dt, t) {
    this.solver.update(dt, t)

    const pos = this.mesh.geometry.attributes.position
    pos.array.set(this.particles.pos)
    pos.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()

    // 内部高光随压力轻微脉动
    this.core.scale.setScalar(this.particles.pressure * (1 + Math.sin(t * 3 + this.solver.phase) * 0.05))
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.core.geometry.dispose()
    this.core.material.dispose()
  }
}
