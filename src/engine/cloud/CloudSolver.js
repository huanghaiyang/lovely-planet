// ============================================================================
// 体积云求解器（分形噪声密度场 + 多层绒团渲染）
// ----------------------------------------------------------------------------
// 云团沿星球上半球分布，每个云团由若干绒球组成；形状、不透明度由
// 多倍频 3D 值噪声（FBM）驱动，绒团分内核亮白、外缘灰蓝两层，随时间
// 沿切向缓慢漂移并上下脉动。coverage 由天气系统联动，控制整体云量与
// 单团可见度。预留体素/光线步进扩展接口。
// ============================================================================
import * as THREE from 'three'
import { PLANET_RADIUS } from '../../planet/sphereSurface.js'

const CLUSTERS = 12
const PUFFS = 9

function hash3(x, y, z) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return n - Math.floor(n)
}
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const xf = x - xi, yf = y - yi, zf = z - zi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const w = zf * zf * (3 - 2 * zf)
  const L = (a, b, t) => a + (b - a) * t
  const c000 = hash3(xi, yi, zi)
  const c100 = hash3(xi + 1, yi, zi)
  const c010 = hash3(xi, yi + 1, zi)
  const c110 = hash3(xi + 1, yi + 1, zi)
  const c001 = hash3(xi, yi, zi + 1)
  const c101 = hash3(xi + 1, yi, zi + 1)
  const c011 = hash3(xi, yi + 1, zi + 1)
  const c111 = hash3(xi + 1, yi + 1, zi + 1)
  const x00 = L(c000, c100, u)
  const x10 = L(c010, c110, u)
  const x01 = L(c001, c101, u)
  const x11 = L(c011, c111, u)
  const y0 = L(x00, x10, v)
  const y1 = L(x01, x11, v)
  return L(y0, y1, w)
}
function fbm(x, y, z) {
  return noise3(x, y, z) * 0.55 +
         noise3(x * 2.1, y * 2.1, z * 2.1) * 0.28 +
         noise3(x * 4.3, y * 4.3, z * 4.3) * 0.17
}

function makePuffTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62)
  g.addColorStop(0, 'rgba(255,255,255,0.98)')
  g.addColorStop(0.45, 'rgba(255,255,255,0.7)')
  g.addColorStop(0.8, 'rgba(255,255,255,0.22)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

const CORE = new THREE.Color(0xffffff)
const EDGE = new THREE.Color(0xc9d6ec)

export class CloudSolver {
  constructor() {
    this.group = new THREE.Group()
    this.coverage = 0.5
    this._clusters = []
    this._tex = makePuffTexture()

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
      const base = dir.clone().multiplyScalar(radius)

      const puffs = []
      for (let p = 0; p < PUFFS; p++) {
        const seed = fbm(k * 5 + p, p * 2, k)
        const size = 0.26 + seed * 0.32
        const mat = new THREE.SpriteMaterial({
          map: this._tex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.4,
          depthWrite: false
        })
        const sprite = new THREE.Sprite(mat)
        // 绒团在切平面内散开，内核略高、外缘略低
        const offX = (fbm(k, p, 4) - 0.5) * 0.55
        const offY = (fbm(k, p, 5) - 0.5) * 0.28
        const offZ = (fbm(k, p, 6) - 0.5) * 0.55
        sprite.position.copy(base)
          .addScaledVector(t1, offX)
          .addScaledVector(dir, offY)
          .addScaledVector(t2, offZ)
        sprite.scale.setScalar(size)
        this.group.add(sprite)
        puffs.push({
          sprite, size, seed,
          offX, offY, offZ,
          speed: 0.02 + fbm(k, p, 9) * 0.03
        })
      }
      this._clusters.push({ base, dir: dir.clone(), t1: t1.clone(), t2: t2.clone(),
        puffs, angle, radius, speed: 0.015 + fbm(k, 8, 2) * 0.025 })
    }
  }

  setCoverage(v) { this.coverage = Math.min(1, Math.max(0, v)) }

  update(dt, t) {
    const up = new THREE.Vector3(0, 1, 0)
    const dir = new THREE.Vector3()
    const t1 = new THREE.Vector3()
    const t2 = new THREE.Vector3()

    for (const c of this._clusters) {
      c.angle += c.speed * dt
      dir.set(Math.cos(c.angle), 0.35, Math.sin(c.angle)).normalize()
      t1.crossVectors(dir, up)
      if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0); else t1.normalize()
      t2.crossVectors(dir, t1)
      c.base.copy(dir).multiplyScalar(c.radius)

      for (const p of c.puffs) {
        // 时间噪声驱动形态与不透明度
        const density = fbm(p.seed * 10, t * 0.12, 0)
        const visible = this.coverage * (0.35 + density * 0.65)
        p.sprite.position.copy(c.base)
          .addScaledVector(t1, p.offX + Math.sin(t * 0.4 + p.seed * 9) * 0.04)
          .addScaledVector(dir, p.offY + Math.cos(t * 0.3 + p.seed * 5) * 0.03)
          .addScaledVector(t2, p.offZ)

        const breathe = 1 + Math.sin(t * 0.8 + p.seed * 9) * 0.08
        p.sprite.scale.setScalar(p.size * breathe * (0.8 + density * 0.4))
        p.sprite.material.opacity = Math.max(0, visible - 0.12) * 0.65
        // 内核亮白、外缘偏灰蓝
        const edgeMix = THREE.MathUtils.clamp(p.offY * 1.5 + 0.3, 0, 1)
        p.sprite.material.color.copy(CORE).lerp(EDGE, edgeMix)
      }
    }
  }

  dispose() {
    this._tex.dispose()
    this.group.traverse(o => { if (o.material) o.material.dispose() })
  }
}
