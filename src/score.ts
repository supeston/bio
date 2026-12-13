import scoreUrl from './score.bin?url'

// Cue times follow the cuts in this sped-up edit. Columns are the weights
// of the double fold, helix, disc and plume in the vertex shader.
const cues = [
  [0, .23, 0, 0, 0],
  [3.4, .96, 0, 0, 0],
  [6.85, .35, .26, 0, 0],
  [10.2, .03, .95, 0, 0],
  [13.08, 0, .68, 0, .24],
  [13.67, 0, 0, 1, 0],
  [18.8, .06, 0, .58, .35],
  [20.47, 0, 0, .05, .93],
  [27.28, .89, 0, 0, .1],
  [33.9, 0, .89, 0, 0],
  [36, .1, .3, 0, 0],
  [40.32, 0, .92, 0, 0],
  [40.9, 0, 0, .04, .96],
  [47.7, .05, .12, .82, 0],
  [54.52, .9, 0, 0, 0],
  [61.33, .1, .85, 0, 0],
  [68.15, 0, 0, .87, .12],
  [74.42, 0, 0, 0, 1],
  [75.02, 0, 0, 0, 0],
  [81.75, .82, 0, 0, 0],
  [88.6, .12, .82, 0, 0],
  [93.68, 0, .51, .45, 0],
  [95.37, 0, 0, 0, 1],
  [102.2, 0, 0, .98, 0],
  [108.45, .95, 0, 0, 0],
  [109, 0, 1, 0, 0],
  [115.8, 0, .04, .24, .72],
  [122.62, 0, 0, 1, 0],
  [129.45, 1, 0, 0, 0],
  [136.24, 0, 0, .1, .88],
  [143, 0, 0, 0, 0],
] as const

export function createScore(track: HTMLAudioElement) {
  let samples: Uint8Array | undefined
  void fetch(scoreUrl).then(response => {
    if (!response.ok) throw new Error(`Score: HTTP ${response.status}`)
    return response.arrayBuffer()
  }).then(data => {
    samples = new Uint8Array(data)
  }).catch(reason => console.warn('Spectral controls unavailable', reason))

  const form = new Float32Array(4)
  const bands: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0]
  let playing = 0

  function sample(dt: number) {
    const seconds = track.currentTime
    const active = !track.paused && !track.ended && track.readyState >= 2
    playing += (Number(active) - playing) * (1 - Math.exp(-dt * (active ? 7 : 4)))
    const frame = seconds * 50
    const index = Math.floor(frame) * bands.length
    for (let i = 0; i < bands.length; i++) {
      const value = samples?.[index + i] ?? 0
      const next = samples?.[index + i + bands.length] ?? value
      const target = (value + (next - value) * (frame % 1)) / 255
      const current = bands[i]!
      const rate = target > current ? 48 : i >= 3 ? 9 : 14
      bands[i] = current + (target - current) * (1 - Math.exp(-dt * rate))
    }
    let j = 1
    while (j < cues.length - 1 && seconds > cues[j]![0]) j++
    const from = cues[j - 1]!
    const to = cues[j]!
    const u = Math.min(1, (seconds - from[0]) / (to[0] - from[0]))
    const progress = u * u * (3 - 2 * u)
    for (let i = 0; i < form.length; i++) {
      const destination = from[i + 1]! * (1 - progress) + to[i + 1]! * progress
      form[i] = form[i]! + (destination - form[i]!) * (1 - Math.exp(-dt * 13))
    }
  }

  return {
    sample, form, bands,
    get playing() { return playing },
    get flow() {
      const [low, voice, air, hit, , weight] = bands
      return playing * (.66 + low * .66 + voice * .75 + air * .42 + hit * .84 + weight * 1.25)
    },
  }
}
