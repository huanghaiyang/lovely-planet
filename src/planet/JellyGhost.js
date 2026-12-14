// ============================================================================
// 果冻小幽灵：果冻软体团块 + 豆豆眼 / 粉腮红 / 微笑，保留治愈表情。
// 软体形变由 JellyBody 驱动，面部随团块一起挤压拉伸。
// ============================================================================
import * as THREE from 'three'
import { PALETTE } from './sphereSurface.js'
import { JellyBody } from '../engine/jelly/JellyBody.js'

export function createJellyGhost() {
  const R = 0.42
  const jelly = new JellyBody(R, PALETTE.ghost, {
    emissive: PALETTE.white, emissiveIntensity: 0.25, softness: 0.05
  })
  const group = jelly.group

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

  // 微笑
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

  // 点光源
  const light = new THREE.PointLight(PALETTE.white, 1.2, 4.5)
  light.position.set(0, 0.3, 0)
  group.add(light)

  group.userData.jelly = jelly
  group.userData.phase = Math.random() * Math.PI * 2
  return group
}
