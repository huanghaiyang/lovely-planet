import { createPhysicsWorld } from '../src/physics/wasmBridge.js'
import { surfaceRadius, randomDir, PLANET_RADIUS } from '../src/planet/sphereSurface.js'

const world = await createPhysicsWorld()
world.setPlanet([0, 0, 0], PLANET_RADIUS, 6.0)

const bodies = []
for (let i = 0; i < 6; i++) {
  const dir = randomDir([0, 0.1, 1])
  const r = 0.12
  const n = dir.map(v => v)
  const len = Math.hypot(...n)
  const nr = n.map(v => v / len)
  const rad = surfaceRadius(dir) + r
  const px = nr[0] * rad, py = nr[1] * rad, pz = nr[2] * rad
  const idx = world.addBody({ px, py, pz, radius: r, mass: 0.6, restitution: 0.25, friction: 0.8, tag: 2 })
  bodies.push({ idx, spawn: [px, py, pz], radius: r })
}

const dt = 1 / 60
for (let s = 0; s < 180; s++) world.step(dt) // 模拟 3 秒

const state = new Float32Array(bodies.length * 8)
world.exportState(state)
let ok = true
bodies.forEach((b, i) => {
  const o = i * 8
  const px = state[o], py = state[o+1], pz = state[o+2]
  const vx = state[o+3], vy = state[o+4], vz = state[o+5]
  const dist = Math.hypot(px, py, pz)
  const dir = [px, py, pz].map(v => v / (dist || 1))
  const expect = surfaceRadius(dir) + b.radius
  const err = Math.abs(dist - expect)
  const speed = Math.hypot(vx, vy, vz)
  const settled = err < 0.15 && speed < 1.0
  if (!settled) ok = false
  console.log(`body ${i}: dist=${dist.toFixed(2)} expect=${expect.toFixed(2)} err=${err.toFixed(3)} speed=${speed.toFixed(3)} ${settled ? 'OK' : 'DRIFT'}`)
})

// 冲量测试：给 0 号一个向外冲量，应先远离再落回
world.impulse(bodies[0].idx, 0, 3, 0)
for (let s = 0; s < 120; s++) world.step(dt)
world.exportState(state)
const d0 = Math.hypot(state[0], state[1], state[2])
console.log(`after impulse + 2s: body0 dist=${d0.toFixed(2)} (应回落到球面附近)`)
console.log(ok ? 'PHYSICS_OK' : 'PHYSICS_FAIL')
process.exit(ok ? 0 : 1)
