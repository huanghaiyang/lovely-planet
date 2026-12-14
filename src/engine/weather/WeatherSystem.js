// ============================================================================
// 星球表面天气系统（八区域 + 平滑过渡 + 局域粒子）
// ----------------------------------------------------------------------------
// 按八分体方向把球面划分为 8 个区域，每区固定一种天气：晴 / 多云 / 雨 /
// 雪 / 雷暴 / 雾 / 风 / 彩虹晴。雨、雪粒子按所属区域天气强度决定是否激活，
// 在区域锥内局域生成；雷暴触发多段分叉电弧与闪光余光；雾团在雾区弥漫。
// 云量 / 雾度 / 风向量对外输出，供毛发、云量联动。
// ============================================================================
import * as THREE from 'three'
import { PLANET_RADIUS, surfaceRadius } from '../../planet/sphereSurface.js'

// 八分体区域中心方向
const CENTERS = [
  [ 1,  1,  1], [-1,  1,  1], [-1, -1,  1], [ 1, -1,  1],
  [ 1,  1, -1], [-1,  1, -1], [-1, -1, -1], [ 1, -1, -1]
].map(v => new THREE.Vector3(...v).normalize())

// 每区天气参数：云量 / 雨强 / 雪强 / 雷暴 / 雾度 / 风力
const WEATHERS = [
  { name: '晴',     cloud: 0.10, rain: 0,   snow: 0,   storm: 0, fog: 0.00, wind: 0.2 },
  { name: '多云',   cloud: 0.80, rain: 0,   snow: 0,   storm: 0, fog: 0.10, wind: 0.3 },
  { name: '雨',     cloud: 0.70, rain: 1,   snow: 0,   storm: 0, fog: 0.20, wind: 0.4 },
  { name: '雪',     cloud: 0.70, rain: 0,   snow: 1,   storm: 0, fog: 0.15, wind: 0.2 },
  { name: '雷暴',   cloud: 0.95, rain: 1,   snow: 0,   storm: 1, fog: 0.25, wind: 0.8 },
  { name: '雾',     cloud: 0.30, rain: 0,   snow: 0,   storm: 0, fog: 1.00, wind: 0.1 },
  { name: '风',     cloud: 0.40, rain: 0,   snow: 0,   storm: 0, fog: 0.00, wind: 1.0 },
  { name: '彩虹晴', cloud: 0.25, rain: 0,   snow: 0,   storm: 0, fog: 0.00, wind: 0.25 }
]

const RAIN_N = 320
const SNOW_N = 280
const FOG_N = 16
// 电弧：主通道 5 段 + 2 条支流各 2 段 = 9 条边
const BOLT_EDGES = 9

const FOG_REGION = 5
const STORM_REGION = 4
const WIND_REGION = 6

function makeFogTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62)
  g.addColorStop(0, 'rgba(255,255,255,0.5)')
  g.addColorStop(0.6, 'rgba(235,242,255,0.22)')
  g.addColorStop(1, 'rgba(235,242,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}

export class WeatherSystem {
  constructor() {
    this.group = new THREE.Group()
    this.names = WEATHERS.map(w => w.name)

    // 全局混合输出
    this.cloud = 0.4
    this.fog = 0
    this.wind = new THREE.Vector3(0.2, 0, 0.1)

    this._buildRain()
    this._buildSnow()
    this._buildFog()
    this._buildLightning()
    this._stormTimer = 1.5
    this._flash = 0
  }

  _regionDir(i) { return CENTERS[i % 8] }

  _buildRain() {
    this.rainPos = new Float32Array(RAIN_N * 2 * 3)   // 头 + 尾
    this.rainHead = new Float32Array(RAIN_N * 3)
    this.rainVel = new Float32Array(RAIN_N * 3)
    this.rainRegion = new Uint8Array(RAIN_N)
    for (let i = 0; i < RAIN_N; i++) {
      this.rainRegion[i] = i % 8
      this._respawnRain(i, true)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3))
    const m = new THREE.LineBasicMaterial({
      color: 0x9fc7ff, transparent: true, opacity: 0.65, depthWrite: false
    })
    this.rain = new THREE.LineSegments(g, m)
    this.rain.frustumCulled = false
    this.group.add(this.rain)
  }

  _buildSnow() {
    this.snowPos = new Float32Array(SNOW_N * 3)
    this.snowVel = new Float32Array(SNOW_N * 3)
    this.snowRegion = new Uint8Array(SNOW_N)
    this.snowSeed = new Float32Array(SNOW_N)
    for (let i = 0; i < SNOW_N; i++) {
      this.snowRegion[i] = i % 8
      this.snowSeed[i] = Math.random() * Math.PI * 2
      this._respawnSnow(i, true)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3))
    const m = new THREE.PointsMaterial({
      color: 0xffffff, size: 0.05, transparent: true, opacity: 0.85, depthWrite: false
    })
    this.snow = new THREE.Points(g, m)
    this.snow.frustumCulled = false
    this.group.add(this.snow)
  }

  _buildFog() {
    this._fogTex = makeFogTexture()
    this.fogPuffs = []
    const c = this._regionDir(FOG_REGION)
    for (let i = 0; i < FOG_N; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this._fogTex, color: 0xeef4ff, transparent: true, opacity: 0.1, depthWrite: false
      })
      const sprite = new THREE.Sprite(mat)
      const off = new THREE.Vector3(
        (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.2)
      sprite.position.copy(c.clone().multiplyScalar(PLANET_RADIUS + 0.35)).add(off)
      sprite.scale.setScalar(0.7 + Math.random() * 0.7)
      sprite.userData.seed = Math.random() * Math.PI * 2
      sprite.userData.off = off
      this.group.add(sprite)
      this.fogPuffs.push(sprite)
    }
  }

  _buildLightning() {
    this.flash = new THREE.PointLight(0xcfe4ff, 0, 9)
    this.group.add(this.flash)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_EDGES * 2 * 3), 3))
    this.bolt = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      color: 0xeaf3ff, transparent: true, opacity: 0, depthWrite: false
    }))
    this.bolt.frustumCulled = false
    this.group.add(this.bolt)
  }

  _respawnRain(i, initial) {
    const c = this._regionDir(this.rainRegion[i])
    const r = PLANET_RADIUS + (initial ? Math.random() * 0.6 : 0.5 + Math.random() * 0.4)
    const off = new THREE.Vector3(
      (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8)
    const p = c.clone().multiplyScalar(r).add(off)
    this.rainHead.set([p.x, p.y, p.z], i * 3)
    this.rainVel.set([-c.x * 2.4, -c.y * 2.4, -c.z * 2.4], i * 3)
  }

  _respawnSnow(i, initial) {
    const c = this._regionDir(this.snowRegion[i])
    const r = PLANET_RADIUS + (initial ? Math.random() * 0.6 : 0.5 + Math.random() * 0.4)
    const off = new THREE.Vector3(
      (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8)
    const p = c.clone().multiplyScalar(r).add(off)
    this.snowPos.set([p.x, p.y, p.z], i * 3)
    this.snowVel.set([-c.x * 0.45, -c.y * 0.45, -c.z * 0.45], i * 3)
  }

  update(dt, t) {
    // 统计全局云量 / 雾度 / 风（各区域平均，作为对外输出）
    let cloud = 0, fog = 0, wind = 0
    for (const w of WEATHERS) { cloud += w.cloud; fog += w.fog; wind += w.wind }
    this.cloud = cloud / WEATHERS.length
    this.fog = fog / WEATHERS.length
    const windMag = wind / WEATHERS.length
    this.wind.set(Math.sin(t * 0.3) * windMag, 0.1, Math.cos(t * 0.23) * windMag)

    this._updateRain(dt)
    this._updateSnow(dt, t)
    this._updateFog(dt, t)
    this._updateLightning(dt)
  }

  _updateRain(dt) {
    const inactive = PLANET_RADIUS * 4
    for (let i = 0; i < RAIN_N; i++) {
      const w = WEATHERS[this.rainRegion[i]]
      const o = i * 3
      if (w.rain <= 0.5) {
        // 非雨区：停放远空，避免可见
        this.rainHead[o] = inactive; this.rainHead[o + 1] = inactive; this.rainHead[o + 2] = inactive
        this._writeRainStreak(i, 0)
        continue
      }
      this.rainHead[o] += this.rainVel[o] * dt
      this.rainHead[o + 1] += this.rainVel[o + 1] * dt
      this.rainHead[o + 2] += this.rainVel[o + 2] * dt
      const d = Math.hypot(this.rainHead[o], this.rainHead[o + 1], this.rainHead[o + 2])
      if (d < surfaceRadius([this.rainHead[o] / d, this.rainHead[o + 1] / d, this.rainHead[o + 2] / d]) + 0.05) {
        this._respawnRain(i, false)
      }
      this._writeRainStreak(i, dt)
    }
    this.rain.geometry.attributes.position.needsUpdate = true
  }

  _writeRainStreak(i, dt) {
    const o = i * 3
    const v = i * 6
    const hx = this.rainHead[o], hy = this.rainHead[o + 1], hz = this.rainHead[o + 2]
    const stretch = 0.05
    this.rainPos[v] = hx; this.rainPos[v + 1] = hy; this.rainPos[v + 2] = hz
    this.rainPos[v + 3] = hx - this.rainVel[o] * stretch
    this.rainPos[v + 4] = hy - this.rainVel[o + 1] * stretch
    this.rainPos[v + 5] = hz - this.rainVel[o + 2] * stretch
  }

  _updateSnow(dt, t) {
    const inactive = PLANET_RADIUS * 4
    for (let i = 0; i < SNOW_N; i++) {
      const w = WEATHERS[this.snowRegion[i]]
      const o = i * 3
      if (w.snow <= 0.5) {
        this.snowPos[o] = inactive; this.snowPos[o + 1] = inactive; this.snowPos[o + 2] = inactive
        continue
      }
      const flutter = 0.16
      this.snowPos[o] += (this.snowVel[o] + Math.sin(t * 1.5 + this.snowSeed[i]) * flutter) * dt
      this.snowPos[o + 1] += this.snowVel[o + 1] * dt
      this.snowPos[o + 2] += (this.snowVel[o + 2] + Math.cos(t * 1.3 + this.snowSeed[i]) * flutter) * dt
      const d = Math.hypot(this.snowPos[o], this.snowPos[o + 1], this.snowPos[o + 2])
      if (d < surfaceRadius([this.snowPos[o] / d, this.snowPos[o + 1] / d, this.snowPos[o + 2] / d]) + 0.05) {
        this._respawnSnow(i, false)
      }
    }
    this.snow.geometry.attributes.position.needsUpdate = true
  }

  _updateFog(dt, t) {
    const c = this._regionDir(FOG_REGION)
    for (let i = 0; i < this.fogPuffs.length; i++) {
      const s = this.fogPuffs[i]
      const seed = s.userData.seed
      s.position.copy(c.clone().multiplyScalar(PLANET_RADIUS + 0.35))
        .add(s.userData.off)
        .add(new THREE.Vector3(
          Math.sin(t * 0.2 + seed) * 0.15,
          Math.cos(t * 0.17 + seed) * 0.1,
          Math.sin(t * 0.23 + seed * 1.3) * 0.15))
      s.material.opacity = this.fog * 0.28 * (0.6 + Math.sin(t * 0.5 + seed) * 0.2)
    }
  }

  _updateLightning(dt) {
    this._stormTimer -= dt
    if (this._stormTimer <= 0) {
      this._flash = 1
      this._stormTimer = 2.5 + Math.random() * 4
      this._strikeBolt()
    }
    this._flash = Math.max(0, this._flash - dt * 3.2)
    this.flash.intensity = this._flash * 5
    this.bolt.material.opacity = this._flash
  }

  _strikeBolt() {
    const c = this._regionDir(STORM_REGION)
    const top = c.clone().multiplyScalar(PLANET_RADIUS + 0.8)
    const bottom = c.clone().multiplyScalar(surfaceRadius(c.toArray()) + 0.05)
    const verts = this.bolt.geometry.attributes.position.array
    const tmp = new THREE.Vector3()
    let edge = 0

    // 主通道 5 段，中点向切向随机抖动
    let prev = top.clone()
    const mainNodes = [prev.clone()]
    for (let k = 1; k <= 5; k++) {
      const p = top.clone().lerp(bottom, k / 5)
      p.x += (Math.random() - 0.5) * 0.18
      p.y += (Math.random() - 0.5) * 0.18
      p.z += (Math.random() - 0.5) * 0.18
      mainNodes.push(p.clone())
      const oo = edge * 6
      verts[oo] = prev.x; verts[oo + 1] = prev.y; verts[oo + 2] = prev.z
      verts[oo + 3] = p.x; verts[oo + 4] = p.y; verts[oo + 5] = p.z
      edge++
      prev = p
    }

    // 两条支流：从主通道中部向切向分叉
    for (let b = 0; b < 2; b++) {
      const start = mainNodes[2 + b].clone()
      const tangent = new THREE.Vector3(
        Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(c).normalize()
      let pPrev = start
      for (let k = 1; k <= 2; k++) {
        const p = start.clone()
          .addScaledVector(tangent, k * 0.12)
          .addScaledVector(c, -k * 0.08)
        tmp.set((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08)
        p.add(tmp)
        const oo = edge * 6
        verts[oo] = pPrev.x; verts[oo + 1] = pPrev.y; verts[oo + 2] = pPrev.z
        verts[oo + 3] = p.x; verts[oo + 4] = p.y; verts[oo + 5] = p.z
        edge++
        pPrev = p
      }
    }
    this.bolt.geometry.attributes.position.needsUpdate = true
  }

  dispose() {
    this.rain.geometry.dispose(); this.rain.material.dispose()
    this.snow.geometry.dispose(); this.snow.material.dispose()
    this.bolt.geometry.dispose(); this.bolt.material.dispose()
    this._fogTex.dispose()
    this.fogPuffs.forEach(s => s.material.dispose())
  }
}
