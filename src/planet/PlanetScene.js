// ============================================================================
// 球形迷你星球场景：空荡的毛绒星球——仅保留星球基底与密集毛发，
// 移除表面物体、水体、云与天气；保留缩放交互与缓慢自转。
// ============================================================================
import * as THREE from 'three'
import { createPlanetBase } from './fuzzy/planetSphere.js'
import { PALETTE, PLANET_RADIUS, PLANET_GRAVITY } from './sphereSurface.js'
import { createPhysicsWorld } from '../physics/wasmBridge.js'
import { HairSystem } from '../engine/hair/HairSystem.js'
import { WindField } from '../engine/wind/WindField.js'

export class PlanetScene {
  constructor(canvas) {
    this.canvas = canvas
    this.clock = new THREE.Clock()

    // 缩放状态
    this.camTarget = new THREE.Vector3(0, 0.2, 0)
    this.minDist = 4.5
    this.maxDist = 16
    this._activePointers = new Map()
    this._pinchDist = null
    // 右键旋转状态
    this._rotating = false
    this._lastRot = { x: 0, y: 0 }

    this._onResize = this._resize.bind(this)
    this._onWheel = this._wheel.bind(this)
    this._onPointerDown = this._pointerDown.bind(this)
    this._onPointerMove = this._pointerMove.bind(this)
    this._onPointerUp = this._pointerUp.bind(this)
    this._onContextMenu = (e) => e.preventDefault()
  }

  async init() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

    this.scene = new THREE.Scene()
    this.scene.background = this._makeSkyGradient()
    this.scene.fog = new THREE.Fog(PALETTE.sky, 14, 30)

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
    this.camera.position.set(0, 1.5, 10.6)
    this.camera.lookAt(this.camTarget)

    const hemi = new THREE.HemisphereLight(PALETTE.skyDeep, PALETTE.grassDeep, 1.15)
    this.scene.add(hemi)
    const sun = new THREE.DirectionalLight(PALETTE.white, 1.25)
    sun.position.set(5, 8, 4)
    this.scene.add(sun)
    const fill = new THREE.DirectionalLight(PALETTE.sky, 0.5)
    fill.position.set(-6, 3, 5)
    this.scene.add(fill)

    // 物理世界：球心引力 + 球面碰撞（保留后端，供后续扩展）
    this.physics = await createPhysicsWorld()
    this.physics.setPlanet([0, 0, 0], PLANET_RADIUS, PLANET_GRAVITY)

    // 星球组：基底 + 密集毛发（无其他物体）
    this.planetGroup = new THREE.Group()
    this.scene.add(this.planetGroup)
    this.planetGroup.add(createPlanetBase())

    // 风场：可见风带轨迹 + 毛发受风采样
    this.windField = new WindField()
    this.planetGroup.add(this.windField.group)

    // 毛发：按簇解算 + 视觉剔除，受风来自风场
    this.hair = new HairSystem(this.windField)
    this.planetGroup.add(this.hair.group)

    window.addEventListener('resize', this._onResize)
    this.canvas.addEventListener('contextmenu', this._onContextMenu)
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false })
    this.canvas.addEventListener('pointerdown', this._onPointerDown)
    this.canvas.addEventListener('pointermove', this._onPointerMove)
    this.canvas.addEventListener('pointerup', this._onPointerUp)
    this.canvas.addEventListener('pointercancel', this._onPointerUp)
    this._resize()
    window.__planet = this
  }

  _pointerDown(e) {
    if (e.button === 2) {
      this._rotating = true
      this._lastRot.x = e.clientX
      this._lastRot.y = e.clientY
      this.canvas.setPointerCapture?.(e.pointerId)
      return
    }
    this._activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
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
    // 右键拖动：绕目标点轨道旋转相机
    if (this._rotating) {
      const dx = e.clientX - this._lastRot.x
      const dy = e.clientY - this._lastRot.y
      this._lastRot.x = e.clientX
      this._lastRot.y = e.clientY
      this._orbit(dx, dy)
      return
    }
    if (!this._activePointers.has(e.pointerId)) return
    this._activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this._activePointers.size === 2) {
      const pts = [...this._activePointers.values()]
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      if (this._pinchDist != null && d > 0) this._dolly(this._pinchDist / d)
      this._pinchDist = d
    }
  }

  /** 球面轨道旋转：theta 水平拖动，phi 垂直拖动并限制在极区外 */
  _orbit(dx, dy) {
    const offset = this.camera.position.clone().sub(this.camTarget)
    const sph = new THREE.Spherical().setFromVector3(offset)
    sph.theta -= dx * 0.006
    sph.phi = Math.min(Math.PI - 0.12, Math.max(0.12, sph.phi - dy * 0.006))
    offset.setFromSpherical(sph)
    this.camera.position.copy(this.camTarget).add(offset)
    this.camera.lookAt(this.camTarget)
  }

  _pointerUp(e) {
    if (e.button === 2) {
      this._rotating = false
      return
    }
    this._activePointers.delete(e.pointerId)
    if (this._activePointers.size < 2) this._pinchDist = null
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

    // 星球缓慢自转；按住右键旋转时暂停自转
    if (!this._rotating) this.planetGroup.rotation.y += 0.05 * dt
    this.planetGroup.updateMatrixWorld(true)

    // 风场更新（可见风带轨迹），毛发按簇受风解算
    this.windField.update(dt, t)
    this.camera.updateMatrixWorld()
    this.hair.update(dt, t, this.camera)

    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.renderer.setAnimationLoop(null)
    window.removeEventListener('resize', this._onResize)
    this.canvas.removeEventListener('contextmenu', this._onContextMenu)
    this.canvas.removeEventListener('wheel', this._onWheel)
    this.canvas.removeEventListener('pointerdown', this._onPointerDown)
    this.canvas.removeEventListener('pointermove', this._onPointerMove)
    this.canvas.removeEventListener('pointerup', this._onPointerUp)
    this.canvas.removeEventListener('pointercancel', this._onPointerUp)
    this.hair?.dispose()
    this.windField?.dispose()
  }
}