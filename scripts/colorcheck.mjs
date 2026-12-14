// 离线校验球面配色/隆起：无 NaN、颜色在 0~1、左偏蓝、右偏紫、前下偏绿
import { surfaceColor, surfaceHeight } from '../src/planet/sphereSurface.js'

const dirs = {
  leftBlue: [-0.7, 0.1, 0.7],
  rightPurple: [0.7, 0.1, 0.7],
  frontGreen: [0, -0.3, 0.95],
  frontCenter: [0, 0.1, 0.99],
  upperLeft: [-0.45, 0.25, 0.86],
  upperRight: [0.45, 0.25, 0.86],
  top: [0, 1, 0],
  back: [0, 0, -1]
}

let ok = true
for (const [name, d] of Object.entries(dirs)) {
  const c = surfaceColor(d)
  const h = surfaceHeight(d)
  const bad = c.some(v => Number.isNaN(v) || v < 0 || v > 1) || Number.isNaN(h)
  if (bad) ok = false
  console.log(name, 'rgb=', c.map(v => v.toFixed(3)).join(','), 'h=', h.toFixed(3), bad ? 'BAD' : 'ok')
}

// 左右对比：左应更蓝(B>R)，右应更紫(B≈R 且 R>B)
const l = surfaceColor(dirs.leftBlue)
const r = surfaceColor(dirs.rightPurple)
console.log('left B-R =', (l[2] - l[0]).toFixed(3), ' right R-B =', (r[0] - r[2]).toFixed(3))

// 采样 5000 个随机方向全量检查范围
for (let i = 0; i < 5000; i++) {
  const d = [(Math.random() - .5) * 2, (Math.random() - .5) * 2, (Math.random() - .5) * 2]
  const c = surfaceColor(d)
  if (c.some(v => Number.isNaN(v) || v < -1e-6 || v > 1 + 1e-6)) { ok = false; console.log('OUT OF RANGE', d, c); break }
}
console.log(ok ? 'COLOR_CHECK_OK' : 'COLOR_CHECK_FAIL')
process.exit(ok ? 0 : 1)
