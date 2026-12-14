// ============================================================================
// 粉白雏菊 / 柠檬黄小花 + 绿灌木；花朵可作为物理刚体被点击抛起。
// ============================================================================
import * as THREE from 'three'
import { PALETTE } from './sphereSurface.js'

/**
 * 雏菊
 * @param {number} petals 花瓣数量
 * @param {number} petalColor 花瓣色
 * @param {number} centerColor 花心色
 */
export function createFlower(petals = 8, petalColor = PALETTE.white, centerColor = PALETTE.lemon) {
  const group = new THREE.Group()

  // 茎
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.02, 0.5, 8),
    new THREE.MeshStandardMaterial({ color: PALETTE.grassDeep, roughness: 0.9 })
  )
  stem.position.y = 0.25
  group.add(stem)

  // 花头
  const head = new THREE.Group()
  head.position.y = 0.55

  const petalGeo = new THREE.SphereGeometry(0.09, 12, 12)
  const petalMat = new THREE.MeshStandardMaterial({ color: petalColor, roughness: 0.85 })
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2
    const p = new THREE.Mesh(petalGeo, petalMat)
    p.scale.set(1, 0.45, 0.7)
    p.position.set(Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13)
    p.rotation.y = -a
    head.add(p)
  }
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 16, 16),
    new THREE.MeshStandardMaterial({ color: centerColor, roughness: 0.7, emissive: centerColor, emissiveIntensity: 0.15 })
  )
  head.add(core)
  group.add(head)

  group.userData.head = head
  return group
}

// 圆绒灌木
export function createBush(radius = 0.35, color = PALETTE.grassDeep) {
  const group = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.95 })
  const blobs = 4
  for (let i = 0; i < blobs; i++) {
    const s = radius * (0.6 + Math.random() * 0.4)
    const m = new THREE.Mesh(new THREE.SphereGeometry(s, 16, 16), mat)
    m.position.set(
      (Math.random() - 0.5) * radius,
      s * 0.6,
      (Math.random() - 0.5) * radius
    )
    group.add(m)
  }
  return group
}
