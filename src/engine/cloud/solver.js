// ============================================================================
// 体积云 · 云团求解核心
// ----------------------------------------------------------------------------
// 管理上半球云团的空间布局、切向漂移、上下脉动与云量驱动的可见度。
// 本模块只更新几何与密度数据，精灵渲染由 CloudSolver 门面完成。
// ============================================================================
import * as THREE from 'three'
import { PLANET_RADIUS } from '../../planet/sphereSurface.js'
import { fbm } from './noise.js'
import { puffSize, puffOpacity, breathe, tint } from './density.js'

const CLUSTERS = 12
const PUFFS = 9

export class CloudCore {
  constructor() {
    this.coverage = 0.5
    this.clusters = []
    const up = new THREE.Vector3(0, 1, 0)
    const dir = new THREE.Vector3()
    const t1 = new THREE.Vector3()
    const t2 = new THREE.Vector3()

    for (let k = 0; k < CLUSTERS; k++) {
      const angle = (k / CLUSTERS) * Math.PI * 2
      const elev = 0.2 + fbm(k, 3, 1) * 0.55
      dir.set(Math.cos(angle) * elev, 0.35 + elev * 0.5, Math.sin(angle) * elev).normalize()
      t1.crossVectors(dir, up)
      if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0); else t1.normalize()
      t2.crossVectors(dir, t1)

      const radius = PLANET_RADIUS + 0.55 + fbm(k, 1, 7) * 0.35
      const puffs = []
      for (let p = 0; p < PUFFS; p++) {
        const seed = fbm(k * 5 + p, p * 2, k)
        puffs.push({
          seed,
          offX: (fbm(k, p, 4) - 0.5) * 0.55,
          offY: (fbm(k, p, 5) - 0.5) * 0.28,
          offZ: (fbm(k, p, 6) - 0.5) * 0.55,
          size: puffSize(seed),
          speed: 0.02 + fbm(k, p, 9) * 0.03
        })
      }
      this.clusters.push({
        angle, radius,
        speed: 0.015 + fbm(k, 8, 2) * 0.025,
        dir: dir.clone(), base: new THREE.Vector3(),
        t1: t1.clone(), t2: t2.clone(), puffs
      })
    }
  }

  setCoverage(v) {
    this.coverage = Math.min(1, Math.max(0, v))
  }

  /**
   * 推进云团漂移与脉动，返回每颗绒团的渲染数据供门面写入精灵。
   * @returns {Array<{position:THREE.Vector3, scale:number, opacity:number, tint:[number,number,number]}>}
   */
  update(dt, t) {
    const up = new THREE.Vector3(0, 1, 0)
    const out = []
    const dir = new THREE.Vector3()
    const t1 = new THREE.Vector3()
    const t2 = new THREE.Vector3()

    for (const c of this.clusters) {
      c.angle += c.speed * dt
      dir.set(Math.cos(c.angle), 0.35, Math.sin(c.angle)).normalize()
      t1.crossVectors(dir, up)
      if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0); else t1.normalize()
      t2.crossVectors(dir, t1)
      c.base.copy(dir).multiplyScalar(c.radius)

      for (const p of c.puffs) {
        const position = c.base.clone()
          .addScaledVector(t1, p.offX + Math.sin(t * 0.4 + p.seed * 9) * 0.04)
          .addScaledVector(dir, p.offY + Math.cos(t * 0.3 + p.seed * 5) * 0.03)
          .addScaledVector(t2, p.offZ)
        const scale = p.size * breathe(p.seed, t) * (0.8 + p.seed * 0.4)
        const opacity = puffOpacity(p.seed, this.coverage)
        const edgeMix = Math.min(1, p.offY * 1.5 + 0.3)
        out.push({ position, scale, opacity, tint: tint(edgeMix) })
      }
    }
    return out
  }
}
