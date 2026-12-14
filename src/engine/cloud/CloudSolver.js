// ============================================================================
// 体积云求解器 · 渲染门面
// ----------------------------------------------------------------------------
// 持有 CloudCore 求解核心与精灵渲染层：把每帧求解出的位置/缩放/不透明度/
// 色调写入对应绒团精灵。云量由天气系统通过 setCoverage 联动。
// 密度外观见 density.js，噪声见 noise.js，布局求解见 solver.js。
// ============================================================================
import * as THREE from 'three'
import { CloudCore } from './solver.js'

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

export class CloudSolver {
  constructor() {
    this.group = new THREE.Group()
    this.core = new CloudCore()
    this._tex = makePuffTexture()
    this._sprites = []

    // 与核心绒团数量对齐，预创建精灵
    const total = this.core.clusters.reduce((s, c) => s + c.puffs.length, 0)
    for (let i = 0; i < total; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this._tex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.4,
        depthWrite: false
      })
      const sprite = new THREE.Sprite(mat)
      this.group.add(sprite)
      this._sprites.push(sprite)
    }
  }

  setCoverage(v) {
    this.core.setCoverage(v)
  }

  update(dt, t) {
    const frames = this.core.update(dt, t)
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i]
      const sprite = this._sprites[i]
      if (!sprite) continue
      sprite.position.copy(f.position)
      sprite.scale.setScalar(f.scale)
      sprite.material.opacity = f.opacity
      sprite.material.color.setRGB(f.tint[0], f.tint[1], f.tint[2])
    }
  }

  dispose() {
    this._tex.dispose()
    for (const s of this._sprites) s.material.dispose()
  }
}
