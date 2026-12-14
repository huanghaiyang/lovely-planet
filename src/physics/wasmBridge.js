// ============================================================================
// 球形星球物理桥接层：优先加载 C++ 编译的 WASM 引擎；未检测到产物时回退到
// 同接口 JS 镜像。模型为「中心引力 + 球面刚体碰撞」：
//   - 重力始终指向行星球心；
//   - 刚体与球面做径向碰撞（法线 = 径向），含回弹、切向摩擦、接地判定；
//   - 刚体之间球-球冲量求解；
//   - 接触休眠、冲量施加、越界回出生点。
// 接口与 cpp/bindings.cpp 的 extern "C" 函数一一对应。
// ============================================================================
import { surfaceRadius } from '../planet/sphereSurface.js'

// ------------------------------- JS 镜像实现 --------------------------------
class MirrorWorld {
  constructor() {
    this.bodies = []
    this.center = [0, 0, 0]
    this.radius = 3.0
    this.gravity = 6.0
  }

  setPlanet(center, radius, gravity) {
    this.center = [...center]
    this.radius = radius
    this.gravity = gravity
  }

  addBody(b) {
    this.bodies.push({
      px: b.px, py: b.py, pz: b.pz,
      vx: 0, vy: 0, vz: 0,
      radius: b.radius, mass: b.mass,
      invMass: b.mass > 0 ? 1 / b.mass : 0,
      restitution: b.restitution, friction: b.friction,
      tag: b.tag, grounded: false, sleep: 0,
      spawn: { x: b.px, y: b.py, z: b.pz }
    })
    return this.bodies.length - 1
  }

  impulse(i, ix, iy, iz) {
    const b = this.bodies[i]
    if (!b || b.invMass === 0) return
    b.vx += ix * b.invMass; b.vy += iy * b.invMass; b.vz += iz * b.invMass
    b.sleep = 0
  }

  resetBody(i, x, y, z) {
    const b = this.bodies[i]
    if (!b) return
    b.px = x; b.py = y; b.pz = z
    b.vx = 0; b.vy = 0; b.vz = 0
  }

  step(dt) {
    const sub = 4, h = dt / sub
    for (let s = 0; s < sub; s++) {
      this._integrate(h)
      this._collidePlanet()
      this._collideBodies()
    }
    this._sleepCheck()
  }

  _integrate(h) {
    for (const b of this.bodies) {
      if (b.invMass === 0) continue
      // 指向球心的引力
      const dx = this.center[0] - b.px
      const dy = this.center[1] - b.py
      const dz = this.center[2] - b.pz
      const d = Math.hypot(dx, dy, dz) || 1
      const g = this.gravity
      b.vx += (dx / d) * g * h
      b.vy += (dy / d) * g * h
      b.vz += (dz / d) * g * h
      b.px += b.vx * h; b.py += b.vy * h; b.pz += b.vz * h
    }
  }

  _collidePlanet() {
    for (const b of this.bodies) {
      if (b.invMass === 0) continue
      const dx = b.px - this.center[0]
      const dy = b.py - this.center[1]
      const dz = b.pz - this.center[2]
      const d = Math.hypot(dx, dy, dz) || 1e-6
      const nx = dx / d, ny = dy / d, nz = dz / d
      const surf = surfaceRadius([nx, ny, nz])
      const limit = surf + b.radius
      b.grounded = false

      if (d < limit) {
        const pen = limit - d
        b.px += nx * pen; b.py += ny * pen; b.pz += nz * pen
        const vn = b.vx * nx + b.vy * ny + b.vz * nz
        if (vn < 0) {
          // 法向回弹冲量
          const jn = -(1 + b.restitution) * vn
          b.vx += nx * jn * b.invMass
          b.vy += ny * jn * b.invMass
          b.vz += nz * jn * b.invMass
          // 切向摩擦（相对球面的滑动减速）
          const tvx = b.vx - nx * vn, tvy = b.vy - ny * vn, tvz = b.vz - nz * vn
          const damp = Math.max(0, 1 - b.friction * 0.08)
          b.vx = nx * vn + tvx * damp
          b.vy = ny * vn + tvy * damp
          b.vz = nz * vn + tvz * damp
        }
        b.grounded = true
      }
    }
  }

  _collideBodies() {
    const bs = this.bodies
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const A = bs[i], B = bs[j]
        if (A.invMass === 0 || B.invMass === 0) continue
        const dx = B.px - A.px, dy = B.py - A.py, dz = B.pz - A.pz
        const dist = Math.hypot(dx, dy, dz)
        const rSum = A.radius + B.radius
        if (dist >= rSum || dist < 1e-9) continue
        const nx = dx / dist, ny = dy / dist, nz = dz / dist
        const pen = rSum - dist
        const totalInv = A.invMass + B.invMass
        const corr = pen / totalInv
        A.px -= nx * corr * A.invMass; A.py -= ny * corr * A.invMass; A.pz -= nz * corr * A.invMass
        B.px += nx * corr * B.invMass; B.py += ny * corr * B.invMass; B.pz += nz * corr * B.invMass
        const rvx = B.vx - A.vx, rvy = B.vy - A.vy, rvz = B.vz - A.vz
        const vn = rvx * nx + rvy * ny + rvz * nz
        if (vn > 0) continue
        const e = Math.min(A.restitution, B.restitution)
        const jn = -(1 + e) * vn / totalInv
        A.vx -= nx * jn * A.invMass; A.vy -= ny * jn * A.invMass; A.vz -= nz * jn * A.invMass
        B.vx += nx * jn * B.invMass; B.vy += ny * jn * B.invMass; B.vz += nz * jn * B.invMass
        // 库仑切向摩擦
        const tvx = rvx - nx * vn, tvy = rvy - ny * vn, tvz = rvz - nz * vn
        const mu = Math.min(A.friction, B.friction)
        const jt = Math.max(-mu * jn, Math.min(mu * jn, -Math.hypot(tvx, tvy, tvz) / totalInv))
        const tl = Math.hypot(tvx, tvy, tvz) || 1
        const tx = tvx / tl, ty = tvy / tl, tz = tvz / tl
        A.vx -= tx * jt * A.invMass; A.vy -= ty * jt * A.invMass; A.vz -= tz * jt * A.invMass
        B.vx += tx * jt * B.invMass; B.vy += ty * jt * B.invMass; B.vz += tz * jt * B.invMass
      }
    }
  }

  _sleepCheck() {
    for (const b of this.bodies) {
      if (b.invMass === 0) continue
      const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz
      if (v2 < 0.004 && b.grounded) {
        if (++b.sleep > 40) { b.vx = b.vy = b.vz = 0 }
      } else b.sleep = 0
    }
  }

  bodyCount() { return this.bodies.length }

  exportState(out) {
    this.bodies.forEach((b, i) => {
      const o = i * 8
      out[o] = b.px; out[o + 1] = b.py; out[o + 2] = b.pz
      out[o + 3] = b.vx; out[o + 4] = b.vy; out[o + 5] = b.vz
      out[o + 6] = b.radius; out[o + 7] = 1
    })
  }
}

// ------------------------------- WASM 包装 ----------------------------------
class WasmWorld {
  constructor(mod) {
    this.mod = mod
    this.count = 0
    mod._world_create()
  }
  setPlanet(center, radius, gravity) {
    this.mod._world_set_planet(center[0], center[1], center[2], radius, gravity)
  }
  addBody(b) {
    const idx = this.mod._body_add(b.px, b.py, b.pz, b.radius, b.mass,
      b.restitution, b.friction, b.tag)
    this.count++
    return idx
  }
  impulse(i, ix, iy, iz) { this.mod._body_impulse(i, ix, iy, iz) }
  resetBody(i, x, y, z) { this.mod._body_reset(i, x, y, z) }
  step(dt) { this.mod._world_step(dt) }
  bodyCount() { return this.mod._world_count() }
  exportState(out) {
    const n = this.mod._world_count()
    const ptr = this.mod._world_export()
    const mem = this.mod.HEAPF32
    for (let i = 0; i < n * 8; i++) out[i] = mem[ptr / 4 + i]
  }
}

// ------------------------------- 工厂 --------------------------------------
let cached = null

export async function createPhysicsWorld() {
  if (cached) return cached
  try {
    const res = await fetch('/wasm/lovely-physics.wasm')
    if (res.ok) {
      const wasm = await res.arrayBuffer()
      const module = await WebAssembly.instantiate(wasm, {})
      cached = new WasmWorld(module.instance.exports)
      cached.backend = 'cpp-wasm'
      return cached
    }
  } catch { /* 回退镜像 */ }
  cached = new MirrorWorld()
  cached.backend = 'js-mirror'
  return cached
}
