// 毛发系统纯逻辑冒烟测试（不依赖 WebGL）：
// 布点 -> 簇索引校验 -> 风场推进 -> 簇级求解 -> 视觉剔除 -> 状态纹理校验。
import * as THREE from 'three'
import {
  STRANDS, UNDER_STRANDS, TIP_STRANDS, NODES, CLUSTERS,
  UNDER_PER_CLUSTER, TIP_PER_CLUSTER, HairParticles, LAYER_UNDER
} from '../src/engine/hair/particles.js'
import { WindField } from '../src/engine/wind/WindField.js'
import { HairSolverCore, MAX_SWAY, MAX_BEND } from '../src/engine/hair/solver.js'
import { HairSystem } from '../src/engine/hair/HairSystem.js'

const surfaceRadius = (d) => 3.0 + 0.1 * (d[1] * 0.5 + 0.5)
const surfaceColor = () => [0.59, 0.91, 0.44]

const p = new HairParticles()
p.seedSurface(surfaceRadius, surfaceColor)

if (STRANDS !== UNDER_STRANDS + TIP_STRANDS) throw new Error('STRANDS 与分层数量不符')
if (UNDER_STRANDS !== CLUSTERS * UNDER_PER_CLUSTER) throw new Error('底绒簇数量不符')
if (TIP_STRANDS !== CLUSTERS * TIP_PER_CLUSTER) throw new Error('毛尖簇数量不符')
if (p.rest.length !== STRANDS * NODES * 3) throw new Error('位置缓冲长度错误')

function nanCount(a) { let n = 0; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) n++; return n }
if (nanCount(p.rest) > 0) throw new Error(`静止姿态出现 NaN：${nanCount(p.rest)}`)

// 簇索引连续性：每簇恰好 UNDER_PER_CLUSTER 底绒 + TIP_PER_CLUSTER 毛尖
let under = 0, tip = 0
for (let i = 0; i < STRANDS; i++) {
  if (p.layer[i] === LAYER_UNDER) under++; else tip++
}
if (under !== UNDER_STRANDS || tip !== TIP_STRANDS) throw new Error(`分层计数错误 under=${under} tip=${tip}`)
for (let c = 0; c < CLUSTERS; c++) {
  const i0 = c * UNDER_PER_CLUSTER
  if (p.clusterOf(i0) !== c || p.clusterOf(i0 + UNDER_PER_CLUSTER - 1) !== c) throw new Error(`底绒簇索引错误 c=${c}`)
  const j0 = UNDER_STRANDS + c * TIP_PER_CLUSTER
  if (p.clusterOf(j0) !== c || p.clusterOf(j0 + TIP_PER_CLUSTER - 1) !== c) throw new Error(`毛尖簇索引错误 c=${c}`)
}

// 风场：2 片风带，推进并校验路径方向单位化、网格顶点有限
const wind = new WindField()
if (wind.ribbons.length !== 2) throw new Error(`风带数量应为 2，实际 ${wind.ribbons.length}`)
for (let k = 0; k < 120; k++) wind.update(1 / 60, k / 60)
for (const r of wind.ribbons) {
  const n = r.dirs.length / 3
  for (let k = 0; k < n; k++) {
    const dl = Math.hypot(r.dirs[k * 3], r.dirs[k * 3 + 1], r.dirs[k * 3 + 2])
    if (Math.abs(dl - 1) > 1e-4) throw new Error(`风带路径点非单位方向：k=${k} len=${dl}`)
  }
  if (nanCount(r.pPos) > 0) throw new Error('风粒子位置出现 NaN')
  if (r.sampleCount < 4) throw new Error('风带受风采样点不足')
}
const sampleOut = [0, 0, 0]
wind.sample([p.center[0], p.center[1], p.center[2]], 1.0, sampleOut)
if (nanCount(sampleOut) > 0) throw new Error('风场采样出现 NaN')

// 簇级求解：推进 120 步，校验偏移与弯曲两模态
const solver = new HairSolverCore(p, wind)
for (let k = 0; k < 120; k++) solver.step(1 / 60, k / 60)
if (nanCount(solver.offset) > 0 || nanCount(solver.bend) > 0) throw new Error('簇求解出现 NaN')
let maxOff = 0, maxVel = 0, maxBend = 0
for (let c = 0; c < CLUSTERS; c++) {
  const o = c * 3
  const m = Math.hypot(solver.offset[o], solver.offset[o + 1], solver.offset[o + 2])
  const v = Math.hypot(solver.velocity[o], solver.velocity[o + 1], solver.velocity[o + 2])
  const b = Math.hypot(solver.bend[o], solver.bend[o + 1], solver.bend[o + 2])
  if (m > maxOff) maxOff = m
  if (v > maxVel) maxVel = v
  if (b > maxBend) maxBend = b
}
if (maxOff > MAX_SWAY + 1e-5) throw new Error(`簇偏移超出限幅：${maxOff}`)
if (maxBend > MAX_BEND + 1e-5) throw new Error(`簇弯曲超出限幅：${maxBend}`)
if (maxOff < 1e-4) throw new Error(`风场未驱动毛发：maxOff=${maxOff}`)
if (maxBend < 1e-4) throw new Error(`弯曲模态未被驱动：maxBend=${maxBend}`)

// 视觉剔除：默认相机距离应剔除背面簇；拉近后可见簇减少
const hair = new HairSystem(wind)
const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100)
camera.position.set(0, 1.5, 10.6)
camera.lookAt(new THREE.Vector3(0, 0.2, 0))
camera.updateMatrixWorld()
hair.update(1 / 60, 1.0, camera)
let visFar = 0
for (let c = 0; c < CLUSTERS; c++) visFar += hair._vis[c] ? 1 : 0
camera.position.set(0, 0.2, 4.6)
camera.lookAt(new THREE.Vector3(0, 0.2, 0))
camera.updateMatrixWorld()
hair.update(1 / 60, 1.1, camera)
let visNear = 0
for (let c = 0; c < CLUSTERS; c++) visNear += hair._vis[c] ? 1 : 0
if (visFar <= 0 || visFar >= CLUSTERS) throw new Error(`远景剔除异常：visible=${visFar}/${CLUSTERS}`)
if (visNear <= 0 || visNear >= visFar) throw new Error(`近景剔除异常：near=${visNear} far=${visFar}`)
if (nanCount(hair._state) > 0) throw new Error('簇状态纹理出现 NaN')

console.log(`HAIR_OK strands=${STRANDS} clusters=${CLUSTERS} nodes=${NODES} maxOff=${maxOff.toFixed(4)} maxBend=${maxBend.toFixed(4)} maxVel=${maxVel.toFixed(4)} visFar=${visFar} visNear=${visNear}`)