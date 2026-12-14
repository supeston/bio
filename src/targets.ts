import { siDiscord, siGithub } from 'simple-icons'

export const TARGET_DIM = 256
export const TARGET_POINTS = TARGET_DIM * TARGET_DIM
export const TARGET_LAYERS = 5

type IconTarget = 'telegram' | 'github' | 'discord' | 'antigravity'
export type MorphTarget = 'none' | 'cover' | IconTarget

export const targetIndex: Record<Exclude<MorphTarget, 'none'>, number> = {
  cover: 0,
  telegram: 1,
  github: 2,
  discord: 3,
  antigravity: 4,
}

// One 24-unit outline for both the inline mark and its particle silhouette.
export const antigravityMark = 'M12 1C4.83 1 6.77 14.92 1.04 20.75C-1.35 23.12 1.15 23.53 2.45 22.66C7.68 19.25 7.02 12.85 12 12.85S16.32 19.25 21.55 22.66C22.85 23.53 25.35 23.12 22.96 20.75C17.23 14.92 19.17 1 12 1Z'

// Standalone plane from Simple Icons' siTelegram, with the move made absolute.
export const telegramPlane = 'M16.906 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z'

function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  if (sched?.yield) return sched.yield()
  return new Promise(resolve => setTimeout(resolve, 0))
}

function mulberry32(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Exact 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher).
function edt1d(
  input: Float32Array,
  output: Float32Array,
  v: Int32Array,
  z: Float32Array,
  n: number,
) {
  let k = 0
  v[0] = 0
  z[0] = -1e20
  z[1] = 1e20
  for (let q = 1; q < n; q++) {
    const fq = input[q]!
    let s = ((fq + q * q) - (input[v[k]!]! + v[k]! * v[k]!)) / (2 * (q - v[k]!))
    while (s <= z[k]!) {
      k--
      s = ((fq + q * q) - (input[v[k]!]! + v[k]! * v[k]!)) / (2 * (q - v[k]!))
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = 1e20
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++
    const d = q - v[k]!
    output[q] = d * d + input[v[k]!]!
  }
}

// Interior Euclidean distance (in pixels) to nearest transparent/white pixel.
function interiorDistance(mask: Float32Array, size: number): Float32Array {
  const INF = 1e9
  const grid = new Float32Array(size * size)
  const tmp = new Float32Array(size * size)
  const lineIn = new Float32Array(size)
  const lineOut = new Float32Array(size)
  const v = new Int32Array(size)
  const z = new Float32Array(size + 1)

  for (let i = 0; i < grid.length; i++) {
    grid[i] = mask[i]! > 0.35 ? INF : 0
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) lineIn[y] = grid[y * size + x]!
    edt1d(lineIn, lineOut, v, z, size)
    for (let y = 0; y < size; y++) tmp[y * size + x] = lineOut[y]!
  }
  for (let y = 0; y < size; y++) {
    const row = y * size
    for (let x = 0; x < size; x++) lineIn[x] = tmp[row + x]!
    edt1d(lineIn, lineOut, v, z, size)
    for (let x = 0; x < size; x++) grid[row + x] = Math.sqrt(lineOut[x]!)
  }
  return grid
}

function packSortedCloud(
  xs: Float32Array,
  ys: Float32Array,
  zs: Float32Array,
  tones: Uint8Array,
  edges: Uint8Array,
): Uint16Array {
  // Polar-angle primary sort into 256 equal-count angular slices, then radial
  // sort inside each slice so every particle flows along coherent minimal arcs.
  const angleKeys = new Uint32Array(TARGET_POINTS)
  const invTau = 65536 / (Math.PI * 2)
  for (let i = 0; i < TARGET_POINTS; i++) {
    const a = Math.atan2(ys[i]!, xs[i]!) + Math.PI
    const bucket = Math.min(65535, Math.max(0, Math.floor(a * invTau)))
    angleKeys[i] = ((bucket << 16) | i) >>> 0
  }
  angleKeys.sort()

  const out = new Uint16Array(TARGET_POINTS * 4)
  const sliceKeys = new Uint32Array(TARGET_DIM)
  const clamp16 = (v: number) => Math.min(65535, Math.max(0, Math.round(v * 65535)))

  for (let row = 0; row < TARGET_DIM; row++) {
    const base = row * TARGET_DIM
    for (let col = 0; col < TARGET_DIM; col++) {
      const idx = angleKeys[base + col]! & 0xffff
      const r = Math.hypot(xs[idx]!, ys[idx]!)
      const r16 = Math.min(65535, Math.floor(r * 131072))
      sliceKeys[col] = ((r16 << 16) | idx) >>> 0
    }
    sliceKeys.sort()
    for (let col = 0; col < TARGET_DIM; col++) {
      const idx = sliceKeys[col]! & 0xffff
      const o = (base + col) * 4
      out[o] = clamp16(xs[idx]! + 0.5)
      out[o + 1] = clamp16(ys[idx]! + 0.5)
      out[o + 2] = clamp16((zs[idx]! + 0.25) * 2)
      out[o + 3] = (edges[idx]! << 8) | tones[idx]!
    }
  }
  return out
}

function sampleFromWeights(
  size: number,
  weights: Float32Array,
  fillPoint: (
    i: number,
    px: number,
    py: number,
    rng: () => number,
    xs: Float32Array,
    ys: Float32Array,
    zs: Float32Array,
    tones: Uint8Array,
    edges: Uint8Array,
  ) => void,
  seed: number,
): Uint16Array {
  const totalPixels = size * size
  const cdf = new Float64Array(totalPixels)
  let sum = 0
  for (let i = 0; i < totalPixels; i++) {
    sum += weights[i]!
    cdf[i] = sum
  }
  const rng = mulberry32(seed)
  const xs = new Float32Array(TARGET_POINTS)
  const ys = new Float32Array(TARGET_POINTS)
  const zs = new Float32Array(TARGET_POINTS)
  const tones = new Uint8Array(TARGET_POINTS)
  const edges = new Uint8Array(TARGET_POINTS)

  if (sum <= 1e-6) return packSortedCloud(xs, ys, zs, tones, edges)

  // Stratified linear CDF walk for low-discrepancy ink stippling in O(N).
  let cursor = 0
  for (let i = 0; i < TARGET_POINTS; i++) {
    const target = ((i + rng()) / TARGET_POINTS) * sum
    while (cursor < totalPixels - 1 && cdf[cursor]! < target) cursor++
    const py = Math.floor(cursor / size)
    const px = cursor - py * size
    fillPoint(i, px, py, rng, xs, ys, zs, tones, edges)
  }
  return packSortedCloud(xs, ys, zs, tones, edges)
}

function sampleIconTarget(
  svgPath: string,
  span: number,
  seed: number,
  mode: IconTarget,
): Uint16Array {
  const S = TARGET_DIM
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!

  // First rasterize at full 24x24 coordinates to measure exact tight bounds.
  const path = new Path2D(svgPath)
  const probe = document.createElement('canvas')
  probe.width = probe.height = 192
  const pctx = probe.getContext('2d', { willReadFrequently: true })!
  pctx.scale(8, 8)
  pctx.fillStyle = '#000'
  pctx.fill(path)
  const pdata = pctx.getImageData(0, 0, 192, 192).data
  let minX = 192, minY = 192, maxX = 0, maxY = 0
  for (let y = 0; y < 192; y++) {
    for (let x = 0; x < 192; x++) {
      if (pdata[(y * 192 + x) * 4 + 3]! > 32) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  const bw = Math.max(1, maxX - minX + 1) / 8
  const bh = Math.max(1, maxY - minY + 1) / 8
  const cx = (minX + maxX) / 16
  const cy = (minY + maxY) / 16

  // Draw centered with clean breathing margin inside the 256x256 grid.
  const targetPx = S * 0.84
  const scale = targetPx / Math.max(bw, bh)
  ctx.clearRect(0, 0, S, S)
  ctx.save()
  ctx.translate(S / 2, S / 2)
  ctx.scale(scale, scale)
  ctx.translate(-cx, -cy)
  ctx.fillStyle = '#000'
  ctx.fill(path)
  ctx.restore()

  const rgba = ctx.getImageData(0, 0, S, S).data
  const mask = new Float32Array(S * S)
  for (let i = 0; i < S * S; i++) mask[i] = rgba[i * 4 + 3]! / 255

  const dist = interiorDistance(mask, S)
  let maxDist = 1
  for (let i = 0; i < dist.length; i++) if (dist[i]! > maxDist) maxDist = dist[i]!

  const weights = new Float32Array(S * S)
  for (let i = 0; i < S * S; i++) {
    const m = mask[i]!
    if (m < 0.08) continue
    const d = dist[i]!
    // Emphasize outer silhouette and cutout contours (Octocat, Discord eyes,
    // Telegram wing crease) so edges stay razor-sharp in volumetric stippling.
    const contour = Math.exp(-d * 0.34)
    const interior = 0.72 + 0.28 * Math.sqrt(d / maxDist)
    weights[i] = m * (interior + 1.85 * contour)
  }

  // Slight optical shift keeps the symbol balanced in the right visual field.
  const yBias = mode === 'discord' ? 0.008 : 0

  return sampleFromWeights(
    S,
    weights,
    (i, px, py, rng, xs, ys, zs, tones, edges) => {
      const ux = (px + rng()) / S - 0.5
      const uy = 0.5 - (py + rng()) / S
      const x = ux * span
      const y = uy * span + yBias
      const d = dist[py * S + px]!
      const nd = Math.min(1, d / maxDist)
      const contour = Math.exp(-d * 0.32)

      // Volumetric bas-relief depth: rounded shell with thin edges.
      const shell = Math.sqrt(nd)
      const side = (i & 1) === 0 ? 1 : -1
      const depthFill = Math.pow(rng(), 0.58)
      let z = side * shell * depthFill * 0.072

      let tone = 0.72 + 0.28 * contour
      if (mode === 'telegram') {
        // Fold the paper plane subtly along its diagonal fuselage axis so the
        // upper and lower wings pitch in 3D space like folded origami.
        const axis = ux * 0.52 - uy * 0.85
        const fold = Math.tanh(axis * 10)
        z += 0.042 * Math.abs(fold) - 0.022 * Math.exp(-axis * axis * 95)
        // Subtle darker crease along the center fold line.
        tone = Math.min(1, 0.76 + 0.24 * contour + 0.14 * Math.exp(-axis * axis * 70))
      } else if (mode === 'github') {
        // Gentle spherical coin relief behind the carved-out Octocat silhouette.
        const r2 = ux * ux + uy * uy
        z += Math.max(0, 0.036 * (1 - r2 * 4.2))
        tone = Math.min(1, 0.78 + 0.22 * contour)
      } else if (mode === 'discord') {
        // Sculpted cushion depth around Clyde's face & crisp eye cutouts.
        z += 0.028 * shell
        tone = Math.min(1, 0.76 + 0.24 * contour)
      } else {
        tone = 1
      }

      xs[i] = x
      ys[i] = y
      zs[i] = Math.max(-0.24, Math.min(0.24, z))
      tones[i] = Math.round(Math.min(1, Math.max(0, tone)) * 255)
      edges[i] = Math.round(Math.min(1, Math.max(0, contour)) * 255)
    },
    seed,
  )
}

export async function buildTargets(
  onLayer: (layer: number, data: Uint16Array) => void,
  signal: AbortSignal,
): Promise<void> {
  const iconSpecs: Array<[number, string, number, number, IconTarget]> = [
    [targetIndex.telegram, telegramPlane, 0.60, 0x1a9e5001, 'telegram'],
    [targetIndex.github, siGithub.path, 0.55, 0x6170ab02, 'github'],
    [targetIndex.discord, siDiscord.path, 0.60, 0xd15c0d03, 'discord'],
    [targetIndex.antigravity, antigravityMark, 0.64, 0xa4710004, 'antigravity'],
  ]

  for (const [layer, svgPath, span, seed, mode] of iconSpecs) {
    if (signal.aborted) return
    const cloud = sampleIconTarget(svgPath, span, seed, mode)
    if (signal.aborted) return
    onLayer(layer, cloud)
    await yieldToMain()
  }
}
