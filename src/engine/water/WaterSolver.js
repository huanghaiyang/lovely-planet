// ============================================================================
// 水体求解器 · 渲染门面
// ----------------------------------------------------------------------------
// 持有网格与浅水求解核心，把物理场写到面片顶点：高度驱动 z 位移，坡度
// 驱动泡沫与明暗，深度驱动深水/浅水配色，边缘衰减避免硬边方块。
// 物理计算见 solver.js，邻域算子见 kernels.js，存储见 grid.js。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius } from '../../planet/sphereSurface.js'
import { WaterGrid } from './grid.js'
import { WaterSolverCore } from './solver.js'
import { slopeAt } from './kernels.js'

const GRID = 48
const DEEP = new THREE.Color(0x3f9fe0)
const SHALLOW = new THREE.Color(0x9fe6ff)
const FOAM = new THREE.Color(0xffffff)

export class WaterSolver {
  /**
   * @param {number[]} dir 水体所在球面方向（单位向量）
   * @param {number} size 面片边长
   */
  constructor(dir, size = 1.4) {
    this.dir = new THREE.Vector3(...dir).normalize()
    this.size = size
    this.grid = new WaterGrid(GRID, size)
    this.core = new WaterSolverCore(this.grid, {
      gravity: 1.4, drag: 0.55, viscosity: 0.12, continuity: 0.6, maxHeight: 0.05
    })

    // 初始涟漪 + 两个持续波源
    this.core.drop(GRID / 2, GRID / 2, 0.04)
    this.core.addSource(GRID * 0.3, GRID * 0.4, 0.012, 1.1, 0)
    this.core.addSource(GRID * 0.7, GRID * 0.6, 0.010, 0.9, 1.7)

    const geo = new THREE.PlaneGeometry(size, size, GRID - 1, GRID - 1)
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3))
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.15,
      metalness: 0,
      transparent: true,
      opacity: 0.78,
      clearcoat: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.receiveShadow = true

    // 贴到球面切平面
    const r = surfaceRadius(this.dir.toArray()) + 0.02
    this.mesh.position.copy(this.dir.clone().multiplyScalar(r))
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.dir)

    this.group = new THREE.Group()
    this.group.add(this.mesh)
    this._rippleTimer = 0
    this._c = new THREE.Color()
  }

  update(dt, t) {
    this.core.step(dt, t)

    // 周期随机落滴，维持水面波动
    this._rippleTimer += dt
    if (this._rippleTimer > 2.0) {
      this._rippleTimer = 0
      this.core.drop(
        5 + Math.random() * (GRID - 10),
        5 + Math.random() * (GRID - 10),
        0.035
      )
    }

    const pos = this.mesh.geometry.attributes.position
    const colorAttr = this.mesh.geometry.attributes.color
    const g = this.grid
    const maxH = this.core.maxHeight

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = g.index(x, y)
        const h = g.height[i]
        pos.setZ(i, h)

        const slope = slopeAt(g, x, y)
        const depth = THREE.MathUtils.clamp(0.5 + (h / maxH) * 0.5, 0, 1)
        this._c.copy(SHALLOW).lerp(DEEP, 1 - depth)
        const foam = THREE.MathUtils.clamp(slope * 6, 0, 0.7)
        this._c.lerp(FOAM, foam)

        // 边缘衰减
        const ex = Math.min(x, GRID - 1 - x) / (GRID * 0.18)
        const ey = Math.min(y, GRID - 1 - y) / (GRID * 0.18)
        this._c.multiplyScalar(0.85 + Math.min(1, ex, ey) * 0.15)

        colorAttr.setXYZ(i, this._c.r, this._c.g, this._c.b)
      }
    }
    pos.needsUpdate = true
    colorAttr.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
