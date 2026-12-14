// ============================================================================
// 软体毛发系统 · 渲染门面
// ----------------------------------------------------------------------------
// 持有质点布局、风场与求解核心；把每帧求解出的发丝节点写入 LineSegments
// 缓冲，并生成根→尖的奶白渐变。公共接口保持不变：group / setWind /
// update / dispose。质点见 particles.js，约束见 constraints.js，
// 风场见 wind.js，积分求解见 solver.js。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius, surfaceColor } from '../../planet/sphereSurface.js'
import { STRANDS, NODES, HairParticles } from './particles.js'
import { HairWind } from './wind.js'
import { HairSolverCore } from './solver.js'

export class HairSystem {
  constructor() {
    this.group = new THREE.Group()
    this.particles = new HairParticles()
    this.wind = new HairWind()
    this.solver = new HairSolverCore(this.particles, this.wind)
    this.time = 0

    this.particles.seedSurface(surfaceRadius, surfaceColor)

    const segs = STRANDS * (NODES - 1)
    const posArr = new Float32Array(segs * 2 * 3)
    const colArr = new Float32Array(segs * 2 * 3)
    this._fillColors(colArr)

    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3))
    this.material = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false
    })
    this.lines = new THREE.LineSegments(this.geometry, this.material)
    this.lines.frustumCulled = false
    this.group.add(this.lines)
  }

  setWind(x, y, z) {
    this.wind.setBase(x, y, z)
  }

  update(dt) {
    this.time += dt
    this.solver.step(dt, this.time, surfaceRadius)
    this._writePositions()
    this.geometry.attributes.position.needsUpdate = true
  }

  /** 根 → 中 → 尖逐级向奶白提亮 */
  _fillColors(colArr) {
    const baseC = new THREE.Color()
    const white = new THREE.Color(0xffffff)
    for (let i = 0; i < STRANDS; i++) {
      const ro = i * 3
      baseC.setRGB(
        this.particles.baseCol[ro],
        this.particles.baseCol[ro + 1],
        this.particles.baseCol[ro + 2]
      )
      for (let j = 0; j < NODES - 1; j++) {
        const v = (i * (NODES - 1) + j) * 6
        const f0 = j / (NODES - 1)
        const f1 = (j + 1) / (NODES - 1)
        const c0 = baseC.clone().lerp(white, 0.10 + 0.16 * f0).offsetHSL(0, -0.02 * f0, 0.05 * f0)
        const c1 = baseC.clone().lerp(white, 0.10 + 0.16 * f1).offsetHSL(0, -0.02 * f1, 0.05 * f1)
        colArr[v] = c0.r; colArr[v + 1] = c0.g; colArr[v + 2] = c0.b
        colArr[v + 3] = c1.r; colArr[v + 4] = c1.g; colArr[v + 5] = c1.b
      }
    }
  }

  _writePositions() {
    const out = this.geometry.attributes.position.array
    const pos = this.particles.pos
    let v = 0
    for (let i = 0; i < STRANDS; i++) {
      for (let j = 0; j < NODES - 1; j++) {
        const a = (i * NODES + j) * 3
        const b = (i * NODES + j + 1) * 3
        out[v++] = pos[a]; out[v++] = pos[a + 1]; out[v++] = pos[a + 2]
        out[v++] = pos[b]; out[v++] = pos[b + 1]; out[v++] = pos[b + 2]
      }
    }
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}
