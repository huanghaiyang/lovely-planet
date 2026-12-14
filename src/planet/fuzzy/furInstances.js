// ============================================================================
// 密集绒毛：用 InstancedMesh 在球面均匀铺两层细锥短绒。
// 底层密短形成绒面地毯，顶层疏长给出毛茸轮廓；每根取基底色、尖端提亮，
// 带随机微倾斜，避免规则排列。碰撞/配色与 sphereSurface 共用同一套参数。
// ============================================================================
import * as THREE from 'three'
import { surfaceRadius, surfaceColor } from '../sphereSurface.js'

// 斐波那契球面均匀取点，避免极点聚集
function fibonacciDir(i, n) {
  const phi = Math.acos(1 - 2 * (i + 0.5) / n)
  const theta = Math.PI * (1 + Math.sqrt(5)) * i
  return [
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    Math.sin(phi) * Math.sin(theta)
  ]
}

function buildLayer({ count, lenMin, lenMax, width, tilt, tipLighten }) {
  // 单根绒毛：底部在原点、沿 +Y 立起的细锥（高/半径均为 1，实例里再缩放）
  const geo = new THREE.ConeGeometry(1, 1, 5, 1, false)
  geo.translate(0, 0.5, 0)

  const mat = new THREE.MeshStandardMaterial({ roughness: 1.0, metalness: 0 })
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  mesh.castShadow = false
  mesh.receiveShadow = true
  mesh.frustumCulled = false // 实例遍布球面，关闭默认包围体剔除

  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const n = new THREE.Vector3()
  const t1 = new THREE.Vector3()
  const t2 = new THREE.Vector3()
  const d = new THREE.Vector3()
  const p = new THREE.Vector3()
  const s = new THREE.Vector3()
  const col = new THREE.Color()

  for (let i = 0; i < count; i++) {
    const dir = fibonacciDir(i, count)
    // 方向微抖动，打散规则点阵
    n.set(
      dir[0] + (Math.random() - 0.5) * 0.05,
      dir[1] + (Math.random() - 0.5) * 0.05,
      dir[2] + (Math.random() - 0.5) * 0.05
    ).normalize()

    const r = surfaceRadius(n.toArray())
    p.copy(n).multiplyScalar(r + 0.002)

    // 切向基，供绒毛随机微倾斜
    t1.crossVectors(n, up)
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0)
    else t1.normalize()
    t2.crossVectors(n, t1)
    const rx = (Math.random() - 0.5) * 2
    const ry = (Math.random() - 0.5) * 2
    d.copy(n)
      .addScaledVector(t1, rx * tilt)
      .addScaledVector(t2, ry * tilt)
      .normalize()
    q.setFromUnitVectors(up, d)

    const len = lenMin + Math.random() * (lenMax - lenMin)
    s.set(width, len, width)
    m.compose(p, q, s)
    mesh.setMatrixAt(i, m)

    const c = surfaceColor(n.toArray())
    col.setRGB(c[0], c[1], c[2]).offsetHSL(0, -0.04, tipLighten)
    mesh.setColorAt(i, col)
  }

  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  return mesh
}

export function createFurInstances() {
  const group = new THREE.Group()
  // 底层：密短绒，铺满绒面
  group.add(buildLayer({
    count: 26000, lenMin: 0.014, lenMax: 0.030,
    width: 0.006, tilt: 0.32, tipLighten: 0.03
  }))
  // 顶层：疏长绒，勾勒毛茸轮廓
  group.add(buildLayer({
    count: 8000, lenMin: 0.032, lenMax: 0.052,
    width: 0.005, tilt: 0.5, tipLighten: 0.08
  }))
  return group
}
