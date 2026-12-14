// ============================================================================
// 球形星球基底网格：按球面隆起位移顶点，顶点色做蓝/紫/草绿平滑渐变；
// 基底为带 sheen 的毛绒物理材质。发丝、水体、云、天气由对应引擎模块挂载。
// 物理碰撞面与这里共用 sphereSurface 的高度函数。
// ============================================================================
import * as THREE from 'three'
import { PLANET_RADIUS, surfaceHeight, surfaceColor } from '../sphereSurface.js'

export function createPlanetBase() {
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
  return group
}
