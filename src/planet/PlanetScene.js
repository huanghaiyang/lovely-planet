// ============================================================================
// 球形迷你星球场景：星球网格、贴附表面的幽灵 / 雏菊 / 灌木、可交互物理绒球。
// 渲染循环、Raycaster 点击抛起、物理状态同步、星球缓慢自转。
// ============================================================================
import * as THREE from 'three'
import { createPlanet } from './fuzzy/planetSphere.js'
import { createGhost } from './Ghost.js'
import { createFlower, createBush } from './Flower.js'
import {
  PALETTE, PLANET_RADIUS, PLANET_GRAVITY,
  placeOnSurface, surfaceRadius, randomDir
} from './sphereSurface.js'
import { createPhysicsWorld } from '../physics/wasmBridge.js'

export class PlanetScene {
  constructor(canvas) {
    this.canvas = canvas
    this.interactives = []
    this.bodies = []
    this.decorations = []
    this.clock = new THREE.Clock()
    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2()
    // 缩放状态：相机绕目标点推拉，限制最近/最远
    this.camTarget = new THREE.Vector3(0, 0.2, 0)
    this.minDist = 4.5
    this.maxDist = 16
    this._activePointers = new Map()
    this._pinchDist = null
    this._onResize = this._resize.bind(this)
    this._onPointerDown = this._pointerDown.bind(this)
    this._onWheel = this._wheel.bind(this)
    this._onPointerMove = this._pointerMove.bind(this)
    this._onPointerUp = this._pointerUp.bind(this)
  }

  async init() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(PALETTE.sky)
    this.scene.fog = new THREE.Fog(PALETTE.sky, 12, 26)

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
    this.camera.position.set(0, 2.0, 11.8)
    this.camera.lookAt(this.camTarget)

    const hemi = new THREE.HemisphereLight(PALETTE.skyDeep, PALETTE.grassDeep, 1.15)
    this.scene.add(hemi)
    const sun = new THREE.DirectionalLight(PALETTE.white, 1.25)
    sun.position.set(5, 8, 4)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    this.scene.add(sun)
    // 柔和补光，避免绒面出现死黑阴影
    const fill = new THREE.DirectionalLight(PALETTE.sky, 0.5)
    fill.position.set(-6, 3, 5)
    this.scene.add(fill)

    // 物理世界：中心在球心，球面半径，指向球心的引力
    this.physics = await createPhysicsWorld()
    this.physics.setPlanet([0, 0, 0], PLANET_RADIUS, PLANET_GRAVITY)

    // 星球组：网格 + 表面装饰，随组缓慢自转
    this.planetGroup = new THREE.Group()
    this.scene.add(this.planetGroup)
    this.planetGroup.add(createPlanet())

    this._buildGhost()
    this._buildFlowersAndBushes()
    this._buildPhysicsBalls()

    window.addEventListener('resize', this._onResize)
    this.canvas.addEventListener('pointerdown', this._onPointerDown)
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false })
    this.canvas.addEventListener('pointermove', this._onPointerMove)
    this.canvas.addEventListener('pointerup', this._onPointerUp)
    this.canvas.addEventListener('pointercancel', this._onPointerUp)
    this._resize()
    window.__planet = this
  }

  _buildGhost() {
    this.ghost = createGhost()
    const dir = [0, 0.28, 0.96]
    const normal = placeOnSurface(this.ghost, dir, 0.18)
    this.ghost.userData.normal = normal
    this.ghost.userData.basePos = this.ghost.position.clone()
    this.planetGroup.add(this.ghost)
  }

  _buildFlowersAndBushes() {
    const flowerDirs = [
      { dir: [-0.55, 0.05, 0.83], color: PALETTE.pink,  petals: 7 },
      { dir: [-0.30, -0.15, 0.94], color: PALETTE.white, petals: 8 },
      { dir: [ 0.55, 0.02, 0.83], color: PALETTE.white, petals: 8 },
      { dir: [ 0.34, -0.18, 0.92], color: PALETTE.pink,  petals: 7 },
      { dir: [-0.12, 0.45, 0.88], color: PALETTE.lemon, petals: 6 }
    ]
    for (const f of flowerDirs) {
      const flower = createFlower(f.petals, f.color, PALETTE.lemon)
      placeOnSurface(flower, f.dir, 0.05)
      flower.rotation.y = Math.random() * Math.PI * 2
      this.planetGroup.add(flower)
      this.decorations.push(flower)
    }

    const bushDirs = [
      { dir: [ 0.30, 0.28, 0.91], r: 0.26 },
      { dir: [-0.38, 0.22, 0.90], r: 0.22 },
      { dir: [ 0.12, -0.30, 0.95], r: 0.20 }
    ]
    for (const b of bushDirs) {
      const bush = createBush(b.r)
      placeOnSurface(bush, b.dir, 0.02)
      this.planetGroup.add(bush)
    }
  }

  _buildPhysicsBalls() {
    const colors = [PALETTE.pink, PALETTE.white, PALETTE.lemon, PALETTE.grass]
    for (let i = 0; i < 6; i++) {
      const dir = randomDir([0, 0.1, 1])
      const radius = 0.1 + Math.random() * 0.05
      const n = new THREE.Vector3(...dir).normalize()
      const r = surfaceRadius(dir) + radius
      const pos = n.clone().multiplyScalar(r)

      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 20, 20),
        new THREE.MeshStandardMaterial({
          color: colors[i % colors.length],
          roughness: 0.95,
          emissive: colors[i % colors.length],
          emissiveIntensity: 0.08
        })
      )
      mesh.position.copy(pos)
      mesh.castShadow = true
      this.scene.add(mesh)

      const bodyIdx = this.physics.addBody({
        px: pos.x, py: pos.y, pz: pos.z, radius,
        mass: 0.6, restitution: 0.25, friction: 0.8, tag: 2
      })
      this.bodies.push({ mesh, bodyIdx, spawn: pos.clone(), normal: n.clone() })
      this.interactives.push(mesh)
      mesh.userData.bodyIdx = bodyIdx
    }
  }

  _pointerDown(e) {
    this._activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this._pick(e)
  }

  // 沿相机到目标点的方向推拉缩放，钳制距离
  _dolly(factor) {
    const offset = this.camera.position.clone().sub(this.camTarget)
    const dist = Math.min(this.maxDist, Math.max(this.minDist, offset.length() * factor))
    offset.normalize().multiplyScalar(dist)
    this.camera.position.copy(this.camTarget).add(offset)
    this.camera.lookAt(this.camTarget)
  }

  _wheel(e) {
    e.preventDefault()
    this._dolly(Math.exp(e.deltaY * 0.0012))
  }

  _pointerMove(e) {
    if (!this._activePointers.has(e.pointerId)) return
    this._activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this._activePointers.size === 2) {
      const pts = [...this._activePointers.values()]
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      if (this._pinchDist != null && d > 0) this._dolly(this._pinchDist / d)
      this._pinchDist = d
    }
  }

  _pointerUp(e) {
    this._activePointers.delete(e.pointerId)
    if (this._activePointers.size < 2) this._pinchDist = null
  }

  _pick(e) {
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.interactives, false)
    if (!hits.length) return

    const mesh = hits[0].object
    const body = this.bodies.find(b => b.mesh === mesh)
    if (!body) return

    // 沿球面法线向外抛起，再叠一个随机切向速度，让小球贴着球面滚出
    const n = mesh.position.clone().normalize()
    const tangent = new THREE.Vector3(
      Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5
    ).cross(n).normalize()
    const lift = 2.2 + Math.random() * 1.2
    const kick = 1.2 + Math.random() * 0.8
    const impulse = n.multiplyScalar(lift).add(tangent.multiplyScalar(kick))
    this.physics.impulse(body.bodyIdx, impulse.x, impulse.y, impulse.z)
  }

  _resize() {
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  start() {
    this.renderer.setAnimationLoop(() => this._tick())
  }

  _tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05)
    const t = this.clock.elapsedTime

    this.physics.step(dt)

    // 同步刚体；飞出太远则回出生点
    const state = new Float32Array(this.bodies.length * 8)
    this.physics.exportState(state)
    this.bodies.forEach((b, i) => {
      const o = i * 8
      const px = state[o], py = state[o + 1], pz = state[o + 2]
      const dist = Math.hypot(px, py, pz)
      if (dist > PLANET_RADIUS * 4) {
        this.physics.resetBody(b.bodyIdx, b.spawn.x, b.spawn.y, b.spawn.z)
        b.mesh.position.copy(b.spawn)
      } else {
        b.mesh.position.set(px, py, pz)
      }
    })

    // 星球缓慢自转
    this.planetGroup.rotation.y += 0.05 * dt

    // 幽灵沿法线呼吸漂浮
    const g = this.ghost
    const bob = Math.sin(t * 1.6 + g.userData.phase) * 0.07
    g.position.copy(g.userData.basePos).addScaledVector(g.userData.normal, bob)
    g.rotation.y = Math.sin(t * 0.5) * 0.15
    if (g.userData.head) g.userData.head.rotation.z = Math.sin(t * 1.6) * 0.05

    // 花朵轻摆
    for (const d of this.decorations) {
      if (d.userData.head) {
        d.userData.head.rotation.z = Math.sin(t * 1.2 + d.position.x) * 0.08
      }
    }

    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.renderer.setAnimationLoop(null)
    window.removeEventListener('resize', this._onResize)
    this.canvas.removeEventListener('pointerdown', this._onPointerDown)
    this.canvas.removeEventListener('wheel', this._onWheel)
    this.canvas.removeEventListener('pointermove', this._onPointerMove)
    this.canvas.removeEventListener('pointerup', this._onPointerUp)
    this.canvas.removeEventListener('pointercancel', this._onPointerUp)
  }
}
