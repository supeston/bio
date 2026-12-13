import { siDiscord, siGithub, siTelegram } from 'simple-icons'

export const TARGET_DIM = 256
export const TARGET_POINTS = TARGET_DIM * TARGET_DIM
export const TARGET_LAYERS = 4

export type MorphTarget = 'none' | 'cover' | 'telegram' | 'github' | 'discord'

export const targetIndex: Record<Exclude<MorphTarget, 'none'>, number> = {
  cover: 0,
  telegram: 1,
  github: 2,
  discord: 3,
}

// Extract the standalone paper-plane subpath from simple-icons' Telegram mark.
function telegramPlanePath(): string {
  const start = siTelegram.path.match(/^M(-?[\d.]+)[ ,](-?[\d.]+)/)
  const split = siTelegram.path.match(/zm(-?[\d.]+)[ ,](-?[\d.]+)/)
  if (!start || !split || split.index === undefined) return siTelegram.path
  const x = Number(start[1]) + Number(split[1])
  const y = Number(start[2]) + Number(split[2])
  return `M${x} ${y}` + siTelegram.path.slice(split.index + split[0].length)
}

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

function boxBlur(src: Float32Array, size: number, radius: number): Float32Array {
  const tmp = new Float32Array(size * size)
  const dst = new Float32Array(size * size)
  const inv = 1 / (radius * 2 + 1)
  for (let y = 0; y < size; y++) {
    const row = y * size
    let sum = 0
    for (let k = -radius; k <= radius; k++) {
      sum += src[row + Math.min(size - 1, Math.max(0, k))]!
    }
    for (let x = 0; x < size; x++) {
      tmp[row + x] = sum * inv
      const add = Math.min(size - 1, x + radius + 1)
      const sub = Math.max(0, x - radius)
      sum += src[row + add]! - src[row + sub]!
    }
  }
  for (let x = 0; x < size; x++) {
    let sum = 0
    for (let k = -radius; k <= radius; k++) {
      sum += tmp[Math.min(size - 1, Math.max(0, k)) * size + x]!
    }
    for (let y = 0; y < size; y++) {
      dst[y * size + x] = sum * inv
      const add = Math.min(size - 1, y + radius + 1)
      const sub = Math.max(0, y - radius)
      sum += tmp[add * size + x]! - tmp[sub * size + x]!
    }
  }
  return dst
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
  mode: 'telegram' | 'github' | 'discord',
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
      } else {
        // Sculpted cushion depth around Clyde's face & crisp eye cutouts.
        z += 0.028 * shell
        tone = Math.min(1, 0.76 + 0.24 * contour)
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

function sampleCoverImage(img: HTMLImageElement): Uint16Array {
  const S = TARGET_DIM
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!

  // Paint onto crisp white paper with a small clean margin.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, S, S)
  const pad = Math.round(S * 0.035)
  ctx.drawImage(img, pad, pad, S - pad * 2, S - pad * 2)

  const rgba = ctx.getImageData(0, 0, S, S).data
  const rawDark = new Float32Array(S * S)
  const darkness = new Float32Array(S * S)
  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1
      const o = (y * S + x) * 4
      const luma = (0.2126 * rgba[o]! + 0.7152 * rgba[o + 1]! + 0.0722 * rgba[o + 2]!) / 255
      let d = Math.max(0, 1 - luma)
      // Feather only the outermost 5% border so the crop rim dissolves softly
      // without softening interior hair or collar silhouettes.
      const border = 1 - Math.max(Math.abs(nx), Math.abs(ny))
      const rim = Math.min(1, Math.max(0, (border - 0.015) / 0.055))
      d *= rim * rim * (3 - 2 * rim)
      rawDark[y * S + x] = d
      // High-contrast ink curve keeps white highlights and paper spotless.
      const s = Math.min(1, Math.max(0, (d - 0.11) / 0.82))
      darkness[y * S + x] = s * s * (3 - 2 * s)
    }
  }

  // Sobel gradient boosts fine manga ink strokes strictly on inked pixels
  // (never spilling particles onto adjacent white hair streaks or paper).
  const grad = new Float32Array(S * S)
  for (let y = 1; y < S - 1; y++) {
    for (let x = 1; x < S - 1; x++) {
      const idx = y * S + x
      if (rawDark[idx]! < 0.12) continue
      const tl = rawDark[(y - 1) * S + (x - 1)]!
      const tc = rawDark[(y - 1) * S + x]!
      const tr = rawDark[(y - 1) * S + (x + 1)]!
      const ml = rawDark[y * S + (x - 1)]!
      const mr = rawDark[y * S + (x + 1)]!
      const bl = rawDark[(y + 1) * S + (x - 1)]!
      const bc = rawDark[(y + 1) * S + x]!
      const br = rawDark[(y + 1) * S + (x + 1)]!
      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br
      const inkGate = Math.min(1, Math.max(0, (rawDark[idx]! - 0.12) / 0.24))
      grad[idx] = Math.min(1, Math.hypot(gx, gy) * 0.45) * inkGate
    }
  }

  const softDark = boxBlur(darkness, S, 7)
  const weights = new Float32Array(S * S)
  for (let i = 0; i < S * S; i++) {
    const d = darkness[i]!
    const g = grad[i]!
    if (d < 0.025 && g < 0.06) continue
    // Slightly compress heavy solid-black density while lifting crisp dark
    // linework so both the dark hair mass and fine manga lines read sharply.
    const mass = Math.pow(d, 0.92)
    const stroke = Math.pow(g, 0.9) * 1.15
    weights[i] = mass + stroke
  }

  // Center ink slightly toward the visual center of the illustration.
  let sumW = 0, sumX = 0, sumY = 0
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const w = weights[y * S + x]!
      if (w > 0) {
        sumW += w
        sumX += w * (x / S - 0.5)
        sumY += w * (0.5 - y / S)
      }
    }
  }
  const cx = sumW > 0 ? (sumX / sumW) * 0.35 : 0
  const cy = sumW > 0 ? (sumY / sumW) * 0.35 : 0
  const span = 0.68

  return sampleFromWeights(
    S,
    weights,
    (i, px, py, rng, xs, ys, zs, tones, edges) => {
      const ux = (px + rng()) / S - 0.5 - cx
      const uy = 0.5 - (py + rng()) / S - cy
      const idx = py * S + px
      const d = darkness[idx]!
      const g = grad[idx]!
      const sd = softDark[idx]!
      const r = Math.hypot(ux, uy)

      // Smooth volumetric relief without high-variance Z-noise that would blur
      // fine 2px ink strands under perspective tilt.
      const dome = Math.cos(Math.min(1, r * 2.0) * 1.1) * 0.042
      const strata = (sd - 0.25) * 0.056 + g * 0.018
      const scatter = (rng() * 2 - 1) * (0.003 + 0.006 * sd)
      const z = dome + strata + scatter

      const tone = Math.min(1, Math.pow(d, 0.65) * 0.88 + g * 0.5)
      const edge = Math.min(1, g * 1.55 + (d > 0.72 ? 0.3 : 0))

      xs[i] = ux * span
      ys[i] = uy * span
      zs[i] = Math.max(-0.24, Math.min(0.24, z))
      tones[i] = Math.round(tone * 255)
      edges[i] = Math.round(edge * 255)
    },
    0x51a7c0de,
  )
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load ${url}`))
    img.src = url
  })
}

export async function buildTargets(
  coverUrl: string,
  onLayer: (layer: number, data: Uint16Array) => void,
  signal: AbortSignal,
): Promise<void> {
  // Start fetching the 12 KB cover immediately in parallel with icon builds.
  const coverPromise = loadImage(coverUrl).catch(reason => {
    console.warn('Album cover echo unavailable', reason)
    return null
  })

  // Build social icons first across yielded slices so link hover works within ~15ms.
  const iconSpecs: Array<[number, string, number, number, 'telegram' | 'github' | 'discord']> = [
    [targetIndex.telegram, telegramPlanePath(), 0.60, 0x1a9e5001, 'telegram'],
    [targetIndex.github, siGithub.path, 0.55, 0x6170ab02, 'github'],
    [targetIndex.discord, siDiscord.path, 0.60, 0xd15c0d03, 'discord'],
  ]

  for (const [layer, svgPath, span, seed, mode] of iconSpecs) {
    if (signal.aborted) return
    const cloud = sampleIconTarget(svgPath, span, seed, mode)
    if (signal.aborted) return
    onLayer(layer, cloud)
    await yieldToMain()
  }

  const coverImg = await coverPromise
  if (signal.aborted || !coverImg) return
  const coverCloud = sampleCoverImage(coverImg)
  if (signal.aborted) return
  onLayer(targetIndex.cover, coverCloud)
}
