// ============================================================================
// 果冻小幽灵：果冻软体团块 + 豆豆眼 / 粉腮红 / 微笑，保留治愈表情。
// 软体形变由 JellyBody 驱动，面部随团块一起挤压拉伸。
// ============================================================================
import * as THREE from 'three'
import { PALETTE } from './sphereSurface.js'
import { JellyBody } from '../engine/jelly/JellyBody.js'

export function createJellyGhost() {
  const R = 0.46
  const jelly = new JellyBody(R, PALETTE.ghost, {
    emissive: PALETTE.white, emissiveIntensity: 0.12, softness: 0.05
  })
  const group = jelly.group

  // 身体略呈上宽下窄的圆润幽灵形；局部 +Y 站立朝法线，面部朝 +Z 前向
  jelly.mesh.scale.set(1.0, 1.08, 0.96)

  // 眼睛（贴在前向 +Z 面）
  const eyeGeo = new THREE.SphereGeometry(0.075, 16, 16)
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2b2b3a, roughness: 0.4 })
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat)
  eyeL.position.set(-0.14, 0.07, R * 0.78)
  const eyeR = eyeL.clone()
  eyeR.position.x = 0.14
  group.add(eyeL, eyeR)

  // 腮红
  const cheekGeo = new THREE.SphereGeometry(0.085, 16, 16)
  const cheekMat = new THREE.MeshStandardMaterial({
    color: PALETTE.pink, transparent: true, opacity: 0.85, roughness: 0.8
  })
  const cheekL = new THREE.Mesh(cheekGeo, cheekMat)
  cheekL.position.set(-0.23, -0.06, R * 0.66)
  const cheekR = cheekL.clone()
  cheekR.position.x = 0.23
  group.add(cheekL, cheekR)

  // 微笑（前向 +Z 面，嘴角下弯）
  const mouthCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.08, -0.07, R * 0.82),
    new THREE.Vector3(0, -0.14, R * 0.87),
    new THREE.Vector3(0.08, -0.07, R * 0.82)
  )
  const mouth = new THREE.Mesh(
    new THREE.TubeGeometry(mouthCurve, 12, 0.016, 8, false),
    eyeMat
  )
  group.add(mouth)

  // 点光源（柔和暖光晕，避免过曝）
  const light = new THREE.PointLight(PALETTE.white, 0.4, 2.6)
  light.position.set(0, 0.2, 0.2)
  group.add(light)

  group.userData.jelly = jelly
  group.userData.phase = Math.random() * Math.PI * 2
  return group
}
