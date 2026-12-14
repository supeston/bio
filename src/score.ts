import scoreUrl from './score.bin?url'
import reel0831 from './0831.bin?url'
import reel0829 from './0829.bin?url'
import reel0811 from './0811.bin?url'
import antigravity from './antigravity.bin?url'

async function load(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Score: HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

export function createScore(track: HTMLAudioElement, getVideo: () => HTMLVideoElement) {
  let samples: Uint8Array | undefined
  const reels = new Map<string, Uint8Array>()
  void Promise.all([
    load(scoreUrl).then(bytes => { samples = bytes }),
    load(reel0831).then(bytes => reels.set('0831.mp4', bytes)),
    load(reel0829).then(bytes => reels.set('0829.mp4', bytes)),
    load(reel0811).then(bytes => reels.set('0811.mp4', bytes)),
    load(antigravity).then(bytes => reels.set('antigravity.mp4', bytes)),
  ]).catch(reason => console.warn('Spectral controls unavailable', reason))

  const bands = new Float32Array(4)
  let kick = 0, filmLevel = 0
  let clockTime = 0, lastMediaTime = -1, wasActive = false
  let source = ''
  let envelope: Uint8Array | undefined

  function sample(dt: number, watching: boolean) {
    const active = !track.paused && !track.ended && track.readyState >= 2
    if (active) {
      const mediaTime = track.currentTime
      const rate = Number.isFinite(track.playbackRate) && track.playbackRate > 0 ? track.playbackRate : 1
      if (!wasActive || Math.abs(mediaTime - clockTime) > .12) {
        clockTime = mediaTime
      } else {
        clockTime += dt * rate
        if (mediaTime !== lastMediaTime) {
          clockTime += (mediaTime - clockTime) * (1 - Math.exp(-dt * 14))
        } else {
          clockTime = Math.min(clockTime, mediaTime + .055)
        }
      }
      lastMediaTime = mediaTime
      wasActive = true
    } else {
      wasActive = false
      lastMediaTime = -1
    }

    const frame = Math.max(0, clockTime * 50)
    const index = Math.floor(frame) * 6
    const frac = frame - Math.floor(frame)
    const read = (offset: number, fallback = 0) => {
      const a = samples?.[index + offset] ?? fallback
      const b = samples?.[index + 6 + offset] ?? a
      return (a + (b - a) * frac) / 255
    }
    for (let i = 0; i < bands.length; i++) {
      const target = active ? read(i) : 0
      const current = bands[i]!
      bands[i] = current + (target - current) * (1 - Math.exp(-dt * (target > current ? 22 : 10)))
    }
    const impulse = active ? Math.min(1, Math.max(read(4), read(3) * .42) * 1.15) : 0
    kick += (impulse - kick) * (1 - Math.exp(-dt * (impulse > kick ? 42 : 8.5)))

    const video = getVideo()
    if (watching && (video.currentSrc !== source || !envelope)) {
      source = video.currentSrc
      envelope = reels.get(source.slice(source.lastIndexOf('/') + 1))
    }
    const level = watching && !video.paused ? (envelope?.[Math.floor(video.currentTime * 50)] ?? 0) / 255 : 0
    filmLevel += (level - filmLevel) * (1 - Math.exp(-dt * 18))
  }

  return { sample, bands, get kick() { return kick }, get filmLevel() { return filmLevel } }
}
