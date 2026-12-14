// 毛发系统纯逻辑冒烟测试（不依赖 three）：布点 -> 多步求解 -> 校验计数与无 NaN。
import { STRANDS, UNDER_STRANDS, TIP_STRANDS, NODES, HairParticles, LAYER_UNDER } from '../src/engine/hair/particles.js'
import { HairWind } from '../src/engine/hair/wind.js'
import { HairSolverCore } from '../src/engine/hair/solver.js'

const surfaceRadius = (d) => 3.0 + 0.1 * (d[1] * 0.5 + 0.5)
const surfaceColor = () => [0.59, 0.91, 0.44]

const p = new HairParticles()
p.seedSurface(surfaceRadius, surfaceColor)

if (STRANDS !== UNDER_STRANDS + TIP_STRANDS) throw new Error('STRANDS 与分层数量不符')
if (p.pos.length !== STRANDS * NODES * 3) throw new Error('位置缓冲长度错误')

let under = 0, tip = 0
for (let i = 0; i < STRANDS; i++) {
  if (p.layer[i] === LAYER_UNDER) under++; else tip++
}
if (under !== UNDER_STRANDS || tip !== TIP_STRANDS) throw new Error(`分层计数错误 under=${under} tip=${tip}`)

const wind = new HairWind()
wind.setBase(0.2, 0.05, 0.1)
const solver = new HairSolverCore(p, wind)

function nanCount(a) { let n = 0; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) n++; return n }

for (let k = 0; k < 60; k++) solver.step(1 / 60, k / 60, surfaceRadius)

const posNan = nanCount(p.pos)
const velNan = nanCount(p.vel)
if (posNan > 0) throw new Error(`位置出现 NaN：${posNan}`)
if (velNan > 0) throw new Error(`速度出现 NaN：${velNan}`)

// 发根必须固定在静止位（j=0 不参与积分）
let rootDrift = 0
for (let i = 0; i < STRANDS; i++) {
  const o = i * NODES * 3
  rootDrift += Math.abs(p.pos[o] - p.rest[o]) + Math.abs(p.pos[o+1] - p.rest[o+1]) + Math.abs(p.pos[o+2] - p.rest[o+2])
}
if (rootDrift > 1e-4) throw new Error(`发根未固定：漂移 ${rootDrift}`)

// 平直度：求解后节点应紧贴静止直线姿态，不允许明显弯曲
let maxDev = 0
for (let i = 0; i < STRANDS; i++) {
  for (let j = 0; j < NODES; j++) {
    const o = (i * NODES + j) * 3
    const d = Math.abs(p.pos[o] - p.rest[o]) + Math.abs(p.pos[o+1] - p.rest[o+1]) + Math.abs(p.pos[o+2] - p.rest[o+2])
    if (d > maxDev) maxDev = d
  }
}
if (maxDev > 0.02) throw new Error(`绒毛弯曲过大：最大偏离 ${maxDev}`)

console.log(`HAIR_OK strands=${STRANDS} under=${under} tip=${tip} nodes=${NODES} posNan=${posNan} velNan=${velNan} rootDrift=${rootDrift.toFixed(6)} maxDev=${maxDev.toFixed(5)}`)
