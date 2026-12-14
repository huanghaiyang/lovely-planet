// ============================================================================
// 体积云 · 噪声场
// ----------------------------------------------------------------------------
// 确定性 3D 值噪声及其分形变体：基础值噪声、多倍频 FBM、山脊噪声、
// 湍流与沃罗诺伊近似距离场。供密度场与云团形状采样使用，无外部依赖。
// ============================================================================

export function hash3(x, y, z) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return n - Math.floor(n)
}

function smooth(t) {
  return t * t * (3 - 2 * t)
}

/** 三线性插值值噪声，返回 [0,1] */
export function valueNoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const xf = x - xi, yf = y - yi, zf = z - zi
  const u = smooth(xf), v = smooth(yf), w = smooth(zf)
  const L = (a, b, t) => a + (b - a) * t

  const c000 = hash3(xi, yi, zi)
  const c100 = hash3(xi + 1, yi, zi)
  const c010 = hash3(xi, yi + 1, zi)
  const c110 = hash3(xi + 1, yi + 1, zi)
  const c001 = hash3(xi, yi, zi + 1)
  const c101 = hash3(xi + 1, yi, zi + 1)
  const c011 = hash3(xi, yi + 1, zi + 1)
  const c111 = hash3(xi + 1, yi + 1, zi + 1)

  const x00 = L(c000, c100, u)
  const x10 = L(c010, c110, u)
  const x01 = L(c001, c101, u)
  const x11 = L(c011, c111, u)
  const y0 = L(x00, x10, v)
  const y1 = L(x01, x11, v)
  return L(y0, y1, w)
}

/** 多倍频分形噪声，octaves 控制倍频数，返回 [0,1] */
export function fbm(x, y, z, octaves = 4) {
  let amp = 0.55, freq = 1, sum = 0, norm = 0
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, z * freq)
    norm += amp
    amp *= 0.5
    freq *= 2.03
  }
  return sum / (norm || 1)
}

/** 山脊噪声：把噪声折成 V 形，适合云边缘褶皱 */
export function ridged(x, y, z, octaves = 3) {
  const n = fbm(x, y, z, octaves)
  return 1 - Math.abs(2 * n - 1)
}

/** 湍流：噪声幅度随频率增强 */
export function turbulence(x, y, z, octaves = 3) {
  let sum = 0, norm = 0, amp = 0.5
  for (let o = 0; o < octaves; o++) {
    sum += amp * Math.abs(valueNoise(x * (o + 1), y * (o + 1), z * (o + 1)) * 2 - 1)
    norm += amp
    amp *= 0.5
  }
  return sum / (norm || 1)
}

/** 沃罗诺伊近似：到最近格点的距离 */
export function worley(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  let best = 1
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const px = xi + dx + hash3(xi + dx, yi + dy, zi + dz)
        const py = yi + dy + hash3(yi + dy, zi + dz, xi + dx)
        const pz = zi + dz + hash3(zi + dz, xi + dx, yi + dy)
        const d = Math.hypot(px - x, py - y, pz - z)
        if (d < best) best = d
      }
    }
  }
  return Math.min(1, best)
}
