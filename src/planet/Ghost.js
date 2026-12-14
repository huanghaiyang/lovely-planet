// ============================================================================
// 发光圆润小幽灵：奶白半透明身体 + 柔光 + 豆豆眼 + 粉腮红，轻轻上下漂浮。
// ============================================================================
import * as THREE from 'three'
import { PALETTE } from './sphereSurface.js'

export function createGhost() {
  const group = new THREE.Group()
  const R = 0.42

  // 身体：圆润奶白小幽灵（球体略拉高，底边收进草坡）
  const bodyGeo = new THREE.SphereGeometry(R, 32, 32)
  bodyGeo.scale(1, 1.18, 1)
  const bodyMat = new THREE.MeshStandardMaterial({
    color: PALETTE.ghost,
    roughness: 0.55,
    metalness: 0,
    emissive: PALETTE.white,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.98
  })
  const body = new THREE.Mesh(bodyGeo, bodyMat)
  body.position.y = 0.05
  group.add(body)

  // 外层柔光壳
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.15, 24, 24),
    new THREE.MeshBasicMaterial({
      color: PALETTE.white,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  )
  group.add(glow)

  // 眼睛
  const eyeGeo = new THREE.SphereGeometry(0.055, 16, 16)
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2b2b3a, roughness: 0.4 })
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat)
  eyeL.position.set(-0.13, 0.08, R * 0.82)
  const eyeR = eyeL.clone()
  eyeR.position.x = 0.13
  group.add(eyeL, eyeR)

  // 腮红
  const cheekGeo = new THREE.SphereGeometry(0.07, 16, 16)
  const cheekMat = new THREE.MeshStandardMaterial({
    color: PALETTE.pink, transparent: true, opacity: 0.7, roughness: 0.8
  })
  const cheekL = new THREE.Mesh(cheekGeo, cheekMat)
  cheekL.position.set(-0.22, -0.04, R * 0.72)
  const cheekR = cheekL.clone()
  cheekR.position.x = 0.22
  group.add(cheekL, cheekR)

  // 嘴：小微笑（用一段细管）
  const mouthCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.07, -0.05, R * 0.86),
    new THREE.Vector3(0, -0.12, R * 0.9),
    new THREE.Vector3(0.07, -0.05, R * 0.86)
  )
  const mouth = new THREE.Mesh(
    new THREE.TubeGeometry(mouthCurve, 12, 0.012, 8, false),
    eyeMat
  )
  group.add(mouth)

  // 点光源，照亮周围草坡
  const light = new THREE.PointLight(PALETTE.white, 1.2, 4.5)
  light.position.set(0, 0.3, 0)
  group.add(light)

  group.userData.baseY = 0
  group.userData.phase = Math.random() * Math.PI * 2
  return group
}
