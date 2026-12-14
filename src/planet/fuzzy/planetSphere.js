// ============================================================================
// 球形星球网格：单位球按球面隆起位移顶点，顶点色做蓝/紫/草绿平滑渐变；
// 基底为带 sheen 的毛绒物理材质，表面铺两层密集细锥短绒。
// 物理碰撞面与这里共用 sphereSurface 的高度函数。
// ============================================================================
import * as THREE from 'three'
import { PLANET_RADIUS, surfaceHeight, surfaceColor } from '../sphereSurface.js'
import { createFurInstances } from './furInstances.js'

export function createPlanet() {
  const group = new THREE.Group()

  const geo = new THREE.SphereGeometry(PLANET_RADIUS, 128, 96)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const v = new THREE.Vector3()

  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize()
    const r = PLANET_RADIUS + surfaceHeight(v.toArray())
    pos.setXYZ(i, v.x * r, v.y * r, v.z * r)
    const c = surfaceColor(v.toArray())
    colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2]
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()

  // 毛绒基底：sheen 模拟绒面柔光反射，高粗糙度避免塑料感
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    sheen: 1.0,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0xffffff)
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  group.add(mesh)

  // 两层密集短绒（底层密短 + 顶层疏长）
  group.add(createFurInstances())
  return group
}
