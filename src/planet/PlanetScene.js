// ============================================================================
// 球形迷你星球场景：星球基底、发丝毛发、果冻生物、水体 / 体积云 / 八区域天气，
// 物理同步、点击抛起、缓慢自转。表面物体统一缩放为十分之一。
// ============================================================================
import * as THREE from 'three'
import { createPlanetBase } from './fuzzy/planetSphere.js'
import { createJellyGhost } from './JellyGhost.js'
import { JellyBody } from '../engine/jelly/JellyBody.js'
import { createFlower, createBush } from './Flower.js'
import {
  PALETTE, PLANET_RADIUS, PLANET_GRAVITY,
  placeOnSurface, surfaceRadius, randomDir
} from './sphereSurface.js'
import { createPhysicsWorld } from '../physics/wasmBridge.js'
import { HairSystem } from '../engine/hair/HairSystem.js'
import { WaterSolver } from '../engine/water/WaterSolver.js'
import { CloudSolver } from '../engine/cloud/CloudSolver.js'
import { WeatherSystem } from '../engine/weather/WeatherSystem.js'

const SCALE = 0.1 // 表面小物体尺寸 = 当前十分之一
const GHOST_SCALE = 0.30 // 小幽灵是画面主体，单独放大

export class PlanetScene {
  constructor(canvas) {
    this.canvas = canvas
    this.interactives = []
    this.bodies = []
    this.decorations = []
    this.jellies = []
    this.clock = new THREE.Clock()
    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2()

    // 缩放状态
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
    this.scene.background = this._makeSkyGradient()
    this.scene.fog = new THREE.Fog(PALETTE.sky, 12, 26)

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
    this.camera.position.set(0, 1.5, 10.6)
    this.camera.lookAt(this.camTarget)

    const hemi = new THREE.HemisphereLight(PALETTE.skyDeep, PALETTE.grassDeep, 1.15)
    this.scene.add(hemi)
    const sun = new THREE.DirectionalLight(PALETTE.white, 1.25)
    sun.position.set(5, 8, 4)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    this.scene.add(sun)
    const fill = new THREE.DirectionalLight(PALETTE.sky, 0.5)
    fill.position.set(-6, 3, 5)
    this.scene.add(fill)

    // 物理世界：球心引力 + 球面碰撞
    this.physics = await createPhysicsWorld()
    this.physics.setPlanet([0, 0, 0], PLANET_RADIUS, PLANET_GRAVITY)

    // 星球组
    this.planetGroup = new THREE.Group()
    this.scene.add(this.planetGroup)
    this.planetGroup.add(createPlanetBase())

    // 引擎模块：发丝、水体、云、天气
    this.hair = new HairSystem()
    this.planetGroup.add(this.hair.group)

    this.water = new WaterSolver([-0.55, -0.15, -0.82], 1.0)
    this.planetGroup.add(this.water.group)

    this.cloud = new CloudSolver()
    this.scene.add(this.cloud.group)

    this.weather = new WeatherSystem()
    this.planetGroup.add(this.weather.group)

    this._buildJellyGhost()
    this._buildFlowersAndBushes()
    this._buildJellyBalls()

    window.addEventListener('resize', this._onResize)
    this.canvas.addEventListener('pointerdown', this._onPointerDown)
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false })
    this.canvas.addEventListener('pointermove', this._onPointerMove)
    this.canvas.addEventListener('pointerup', this._onPointerUp)
    this.canvas.addEventListener('pointercancel', this._onPointerUp)
    this._resize()
    window.__planet = this
  }

  _buildJellyGhost() {
    this.ghost = createJellyGhost()
    const dir = [0, 0.28, 0.96]
    const normal = placeOnSurface(this.ghost, dir, 0.18)
    this.ghost.scale.setScalar(GHOST_SCALE)

    // 站立朝向：+Y 对齐法线，+Z 前向取“指向相机”的切向投影
    const up = normal.clone()
    const toCam = this.camera.position.clone().sub(this.ghost.position)
      .projectOnPlane(up).normalize()
    if (toCam.lengthSq() < 1e-6) toCam.set(0, 0, 1)
    const right = new THREE.Vector3().crossVectors(up, toCam).normalize()
    const basis = new THREE.Matrix4().makeBasis(right, up, toCam)
    this.ghost.quaternion.setFromRotationMatrix(basis)

    this.ghost.userData.normal = normal
    this.ghost.userData.basePos = this.ghost.position.clone()
    this.ghost.userData.baseQuat = this.ghost.quaternion.clone()
    this.planetGroup.add(this.ghost)
    this.jellies.push(this.ghost.userData.jelly)
  }

  _buildFlowersAndBushes() {
    // 参考图：左侧一簇粉雏菊，右侧一朵白雏菊，花心柠檬黄
    const flowerDirs = [
      { dir: [-0.62, -0.05, 0.78], color: PALETTE.pink,  petals: 7 },
      { dir: [-0.42, -0.22, 0.88], color: PALETTE.pink,  petals: 7 },
      { dir: [ 0.60, -0.10, 0.79], color: PALETTE.white, petals: 8 }
    ]
    for (const f of flowerDirs) {
      const flower = createFlower(f.petals, f.color, PALETTE.lemon)
      placeOnSurface(flower, f.dir, 0.05)
      flower.scale.setScalar(SCALE)
      flower.rotation.y = Math.random() * Math.PI * 2
      this.planetGroup.add(flower)
      this.decorations.push(flower)
    }

    // 两团圆绿灌木，夹在左右山丘之间的中景
    const bushDirs = [
      { dir: [ 0.16, 0.20, 0.90], r: 0.20 },
      { dir: [-0.14, 0.24, 0.91], r: 0.17 }
    ]
    for (const b of bushDirs) {
      const bush = createBush(b.r)
      placeOnSurface(bush, b.dir, 0.02)
      bush.scale.setScalar(SCALE)
      this.planetGroup.add(bush)
    }
  }

  _buildJellyBalls() {
    const colors = [PALETTE.pink, PALETTE.white, PALETTE.lemon, PALETTE.grass]
    for (let i = 0; i < 6; i++) {
      const dir = randomDir([0, 0.1, 1])
      const radius = (0.1 + Math.random() * 0.05) * SCALE
      const n = new THREE.Vector3(...dir).normalize()
      const r = surfaceRadius(dir) + radius
      const pos = n.clone().multiplyScalar(r)

      const jelly = new JellyBody(radius, colors[i % colors.length], {
        emissive: colors[i % colors.length], emissiveIntensity: 0.08
      })
      jelly.group.position.copy(pos)
      this.scene.add(jelly.group)

      const bodyIdx = this.physics.addBody({
        px: pos.x, py: pos.y, pz: pos.z, radius,
        mass: 0.6, restitution: 0.25, friction: 0.8, tag: 2
      })
      this.bodies.push({ mesh: jelly.group, jelly, bodyIdx, spawn: pos.clone(), normal: n.clone() })
      this.interactives.push(jelly.group)
      jelly.group.userData.bodyIdx = bodyIdx
      this.jellies.push(jelly)
    }
  }

  _pointerDown(e) {
    this._activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this._pick(e)
  }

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

    const n = mesh.position.clone().normalize()
    const tangent = new THREE.Vector3(
      Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5
    ).cross(n).normalize()
    const lift = 2.2 + Math.random() * 1.2
    const kick = 1.2 + Math.random() * 0.8
    const impulse = n.multiplyScalar(lift).add(tangent.multiplyScalar(kick))
    this.physics.impulse(body.bodyIdx, impulse.x, impulse.y, impulse.z)
  }

  /** 生成顶部天蓝、近地平线泛白的竖直渐变背景 */
  _makeSkyGradient() {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 256
    const ctx = canvas.getContext('2d')
    const grad = ctx.createLinearGradient(0, 0, 0, 256)
    grad.addColorStop(0, '#9fd6ff')
    grad.addColorStop(0.55, '#bfe6ff')
    grad.addColorStop(1, '#e6f4ff')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 2, 256)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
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

    // 同步刚体 + 果冻速度形变
    const state = new Float32Array(this.bodies.length * 8)
    this.physics.exportState(state)
    this.bodies.forEach((b, i) => {
      const o = i * 8
      const px = state[o], py = state[o + 1], pz = state[o + 2]
      const vx = state[o + 3], vy = state[o + 4], vz = state[o + 5]
      const dist = Math.hypot(px, py, pz)
      if (dist > PLANET_RADIUS * 4) {
        this.physics.resetBody(b.bodyIdx, b.spawn.x, b.spawn.y, b.spawn.z)
        b.mesh.position.copy(b.spawn)
        b.jelly.setVelocity(0, 0, 0)
      } else {
        b.mesh.position.set(px, py, pz)
        b.jelly.setVelocity(vx, vy, vz)
      }
      b.jelly.update(dt, t)
    })

    // 引擎模块更新
    this.weather.update(dt, t)
    this.cloud.setCoverage(this.weather.cloud)
    this.cloud.update(dt, t)
    this.hair.setWind(this.weather.wind.x, this.weather.wind.y, this.weather.wind.z)
    this.hair.update(dt)
    this.water.update(dt, t)

    // 星球缓慢自转
    this.planetGroup.rotation.y += 0.05 * dt

    // 果冻幽灵呼吸漂浮（保留基准朝向，只绕站立轴叠加小偏航）
    const g = this.ghost
    const bob = Math.sin(t * 1.6 + g.userData.phase) * 0.07
    g.position.copy(g.userData.basePos).addScaledVector(g.userData.normal, bob)
    const yaw = Math.sin(t * 0.5) * 0.15
    g.quaternion.copy(g.userData.baseQuat)
    g.rotateY(yaw)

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
    this.hair?.dispose()
    this.water?.dispose()
    this.cloud?.dispose()
    this.weather?.dispose()
  }
}
