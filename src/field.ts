import vertex from './grain.vert?raw'
import fragment from './grain.frag?raw'
import type { WorkOrientation } from './config'
import { createScore } from './score'
import {
  buildTargets,
  TARGET_DIM,
  TARGET_LAYERS,
  targetIndex,
  type MorphTarget,
} from './targets'

export interface WorkPreviewSpec {
  readonly url: string
  readonly orientation: WorkOrientation
  readonly alt: string
  readonly width: number
  readonly height: number
}

const counts = [840000, 515000, 312000, 190000, 105000, 58000] as const

// Musical breather windows in Wish You Were Mine (in seconds) where the
// album cover briefly echoes in the ink cloud before dissolving back to beats.
const echoWindows: ReadonlyArray<readonly [number, number, number]> = [
  [35.4, 39.2, 0.9],
  [74.7, 79.4, 0.94],
  [141.6, 145.6, 0.92],
]

function echoEnvelope(seconds: number): number {
  let peak = 0
  for (const [start, end, gain] of echoWindows) {
    if (seconds > start && seconds < end) {
      const u = (seconds - start) / (end - start)
      const rise = Math.min(1, u / 0.24)
      const fall = Math.min(1, (1 - u) / 0.3)
      const s = rise < fall ? rise : fall
      const bell = s * s * (3 - 2 * s) * gain
      if (bell > peak) peak = bell
    }
  }
  return peak
}

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)
    if (!shader) {
      gl.deleteProgram(program)
      return null
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Particle shader compile error', gl.getShaderInfoLog(shader))
      gl.deleteShader(shader)
      gl.deleteProgram(program)
      return null
    }
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('Particle shader failed to link', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

  const image = gl.createTexture()
  const targets = gl.createTexture()
  if (!image || !targets) {
    if (image) gl.deleteTexture(image)
    if (targets) gl.deleteTexture(targets)
    gl.deleteProgram(program)
    return null
  }

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, image)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)

  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, targets)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16UI, TARGET_DIM, TARGET_DIM, TARGET_LAYERS)

  const uniform = (name: string) => gl.getUniformLocation(program, name)
  gl.uniform1i(uniform('uImage'), 0)
  gl.uniform1i(uniform('uTargets'), 1)

  return {
    program, image, targets,
    size: uniform('uSize'),
    time: uniform('uTime'),
    radius: uniform('uRadius'),
    tilt: uniform('uTilt'),
    touch: uniform('uTouch'),
    drive: uniform('uDrive'),
    bands: uniform('uBands'),
    form: uniform('uForm'),
    morph: uniform('uMorph'),
    print: uniform('uPrint'),
    film: uniform('uFilm'),
  }
}

export function startField(
  canvas: HTMLCanvasElement,
  track: HTMLAudioElement,
  video: HTMLVideoElement,
  workPrint: HTMLImageElement,
  running: boolean,
) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' })
  if (!gl) return
  let shader = compile(gl)
  if (!shader) return

  const score = createScore(track)
  let watching = false
  let film = 0
  let workTone = 0
  let uploaded = -1
  let dirty = true
  let switching = false
  let switchHold = 0
  let videoFrame = 0
  let beat = 0

  // Adaptive Work ink-preview state (shares TEXTURE0 & expose() with Tape mode).
  let desiredWork: WorkPreviewSpec | null = null
  let displayedWork: WorkPreviewSpec | null = null
  let workSwitchHold = 0
  let exposureOwner: 'tape' | 'work' | 'none' = 'none'
  const decodedImages = new Map<string, HTMLImageElement>()
  const loadingImages = new Map<string, Promise<HTMLImageElement | null>>()

  // Current & target print bounds in normalized canvas space [cx, cy, w, h].
  const currentPrint = new Float32Array([0, 0, 0.5, 0.5])
  const targetPrint = new Float32Array([0, 0, 0.5, 0.5])
  let printReady = false

  // Morph target state: [cover, telegram, github, discord]
  const morph = new Float32Array(TARGET_LAYERS)
  const readyLayers = new Uint8Array(TARGET_LAYERS)
  const layerCache: Array<Uint16Array | null> = [null, null, null, null]
  let manualTarget: MorphTarget = 'none'
  let startEchoAge = -1
  let echoedOnce = false

  function loadWorkImage(url: string): Promise<HTMLImageElement | null> {
    const cached = decodedImages.get(url)
    if (cached) return Promise.resolve(cached)
    const inflight = loadingImages.get(url)
    if (inflight) return inflight
    const promise = new Promise<HTMLImageElement | null>(resolve => {
      const img = new Image()
      img.decoding = 'async'
      img.src = url
      const finish = () => {
        if (img.naturalWidth > 0) {
          decodedImages.set(url, img)
          resolve(img)
        } else {
          resolve(null)
        }
        loadingImages.delete(url)
      }
      if (typeof img.decode === 'function') {
        img.decode().then(finish).catch(() => {
          img.onload = finish
          img.onerror = () => { loadingImages.delete(url); resolve(null) }
        })
      } else {
        img.onload = finish
        img.onerror = () => { loadingImages.delete(url); resolve(null) }
      }
    })
    loadingImages.set(url, promise)
    return promise
  }

  function measureElement(el: HTMLElement, snap: boolean) {
    const bounds = canvas.getBoundingClientRect()
    const print = el.getBoundingClientRect()
    if (bounds.width <= 0 || bounds.height <= 0 || print.width <= 0 || print.height <= 0) return
    targetPrint[0] = (print.left + print.width / 2 - bounds.left) / bounds.width - .5
    targetPrint[1] = .5 - (print.top + print.height / 2 - bounds.top) / bounds.height
    targetPrint[2] = print.width / bounds.width
    targetPrint[3] = print.height / bounds.height
    if (snap || !printReady) {
      currentPrint.set(targetPrint)
      printReady = true
    }
  }

  function applyWorkDom(spec: WorkPreviewSpec) {
    workPrint.dataset.orientation = spec.orientation
    workPrint.width = spec.width
    workPrint.height = spec.height
    if (workPrint.getAttribute('src') !== spec.url) {
      workPrint.src = spec.url
    }
    workPrint.alt = spec.alt
  }

  function uploadImageSource(source: TexImageSource) {
    if (!gl || !shader) return
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, shader.image)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  }

  function uploadLayer(layer: number, data: Uint16Array) {
    if (!gl || !shader) return
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, shader.targets)
    gl.texSubImage3D(
      gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer,
      TARGET_DIM, TARGET_DIM, 1,
      gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, data,
    )
    readyLayers[layer] = 1
  }

  // Decode the native movie once. The same frame supplies the photographic
  // core in the DOM and the pigment sampled by the particle vertices.
  function onFrame() {
    if (!watching) return
    dirty = true
    videoFrame = video.requestVideoFrameCallback(onFrame)
  }

  function updateExposure(dt: number) {
    if (!gl || !shader) return

    if (watching) {
      exposureOwner = 'tape'
      workTone = 0
      workPrint.style.opacity = '0'
      const ready = video.readyState >= 2
      if (switching) {
        switchHold = Math.max(0, switchHold - dt)
        if (film > 0.34) film = Math.max(0.34, film - dt * 3.4)
        if (ready && switchHold <= 0 && film <= 0.52) {
          uploadImageSource(video)
          uploaded = video.currentTime
          dirty = false
          switching = false
        }
        const reveal = Math.max(0, (film - .55) / .45)
        video.style.opacity = String(reveal * reveal * (3 - 2 * reveal))
        return
      }
      if (ready && (dirty || (!videoFrame && Math.abs(video.currentTime - uploaded) >= 1 / 30))) {
        uploadImageSource(video)
        uploaded = video.currentTime
        dirty = false
      }
      const target = uploaded >= 0 ? 1 : 0
      const previous = film
      film = target ? Math.min(1, film + dt * 1.25) : Math.max(0, film - dt * 1.55)
      if (film !== previous) {
        const reveal = Math.max(0, (film - .55) / .45)
        video.style.opacity = String(reveal * reveal * (3 - 2 * reveal))
      }
      return
    }

    if (desiredWork || exposureOwner === 'work') {
      video.style.opacity = '0'
      if (desiredWork) {
        exposureOwner = 'work'
        workTone = 1
        const readyImg = decodedImages.get(desiredWork.url)
        const needsSwap = displayedWork?.url !== desiredWork.url

        if (needsSwap) {
          if (film < 0.14 || !displayedWork) {
            if (readyImg) {
              applyWorkDom(desiredWork)
              measureElement(workPrint, film < 0.05)
              uploadImageSource(readyImg)
              displayedWork = desiredWork
            } else {
              film = Math.max(0, film - dt * 2.4)
            }
          } else {
            workSwitchHold = Math.max(0, workSwitchHold - dt)
            if (film > 0.30) film = Math.max(0.30, film - dt * 4.4)
            if (readyImg && workSwitchHold <= 0 && film <= 0.50) {
              applyWorkDom(desiredWork)
              measureElement(workPrint, false)
              uploadImageSource(readyImg)
              displayedWork = desiredWork
            }
          }
        } else {
          film = Math.min(1, film + dt * 1.75)
        }
      } else {
        film = Math.max(0, film - dt * 2.15)
        if (film === 0) {
          displayedWork = null
          exposureOwner = 'none'
          workTone = 0
        }
      }
      const reveal = Math.max(0, (film - .52) / .48)
      workPrint.style.opacity = String(reveal * reveal * (3 - 2 * reveal))
      return
    }

    // Dissolving leftover Tape exposure back into the free particle sculpture.
    workPrint.style.opacity = '0'
    if (film > 0) {
      film = Math.max(0, film - dt * 1.55)
      const reveal = Math.max(0, (film - .55) / .45)
      video.style.opacity = String(reveal * reveal * (3 - 2 * reveal))
      if (film === 0) exposureOwner = 'none'
    }
  }

  function updateMorph(dt: number) {
    const goals = [0, 0, 0, 0]
    let anyActive = false
    const exposing = watching || desiredWork !== null || film > 0.001

    if (startEchoAge >= 0) {
      if (track.paused || exposing) {
        startEchoAge = -1
      } else {
        startEchoAge += dt
        if (startEchoAge >= 3.85) startEchoAge = -1
      }
    }

    if (!exposing) {
      if (manualTarget !== 'none') {
        const idx = targetIndex[manualTarget]
        if (readyLayers[idx]) {
          goals[idx] = 1
          anyActive = true
        }
      } else if (readyLayers[0] && !track.paused && !track.ended && track.readyState >= 2) {
        let coverAuto = echoEnvelope(track.currentTime)
        if (startEchoAge >= 0) {
          const u = startEchoAge / 3.85
          const rise = Math.min(1, u / 0.22)
          const fall = Math.min(1, (1 - u) / 0.32)
          const s = rise < fall ? rise : fall
          const env = s * s * (3 - 2 * s) * 0.96
          if (env > coverAuto) coverAuto = env
        }
        if (coverAuto > 0.001) {
          goals[0] = coverAuto
          anyActive = true
        }
      }
    }

    // Equal attack/decay rate across all 4 layers during active morphing keeps
    // sum(morph) == 1 across direct symbol-to-symbol switches (zero dip/snap).
    const rate = exposing ? 9.5 : anyActive ? 7.8 : 4.4
    const alpha = 1 - Math.exp(-dt * rate)
    for (let i = 0; i < TARGET_LAYERS; i++) {
      const next = morph[i]! + (goals[i]! - morph[i]!) * alpha
      morph[i] = next < 0.0002 && goals[i] === 0 ? 0 : next
    }
  }

  let frame = 0
  let last = 0
  let time = 0
  let x = 0, y = 0, targetX = 0, targetY = 0
  let pressure = 0, speed = 0, tilt = 0, turn = 0
  let inside = false, pressed = false
  let level = matchMedia('(pointer: coarse)').matches ? 2 : 0
  let samples = 0, sampleTime = 0

  function resize() {
    if (!shader || !gl) return
    const count = counts[level]!
    const ratio = Math.min(2, Math.max(1.45, devicePixelRatio)) * Math.pow(.9, level)
    const size = Math.min(Math.round(canvas.clientWidth * ratio), 2048)
    canvas.width = canvas.height = size
    gl.viewport(0, 0, size, size)
    if (watching) {
      measureElement(video, true)
    } else if (desiredWork || displayedWork) {
      measureElement(workPrint, true)
    } else {
      measureElement(video, true)
    }
    gl.uniform1f(shader.size, size)
    gl.uniform1f(shader.radius, Math.sqrt(counts[0] / count))
    draw()
  }

  function draw() {
    if (!gl || !shader) return
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform1f(shader.time, time)
    const { bands, playing } = score
    gl.uniform4f(shader.drive, playing, bands[4], bands[5], beat)
    gl.uniform4f(shader.bands, bands[0], bands[1], bands[2], bands[3])
    gl.uniform4fv(shader.form, score.form)
    gl.uniform4fv(shader.morph, morph)
    gl.uniform4fv(shader.print, currentPrint)
    gl.uniform2f(shader.film, film, workTone)
    gl.uniform3f(shader.tilt, tilt, turn, .042 * Math.sin(.23 * time) + .2 * tilt)
    gl.uniform3f(shader.touch, x, y, pressure)
    gl.drawArrays(gl.POINTS, 0, counts[level]!)
  }

  function tick(now: number) {
    const elapsed = last ? now - last : 16.67
    last = now
    const dt = Math.min(elapsed * .001, .05)
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    if (watching || desiredWork !== null || film > 0) updateExposure(dt)
    const printEase = ease(14)
    for (let i = 0; i < 4; i++) {
      currentPrint[i] = currentPrint[i]! + (targetPrint[i]! - currentPrint[i]!) * printEase
    }
    if (!track.paused || score.playing > .0001) {
      score.sample(dt)
      // Keep the travelling wave locked to the kick grid, including after seeking.
      beat = (track.currentTime - .05) * 141 / 60
    }
    updateMorph(dt)
    time += dt * (.75 + speed * .45 + score.flow)
    x += (targetX - x) * ease(11)
    y += (targetY - y) * ease(11)
    tilt += ((inside ? x * .4 : 0) - tilt) * ease(4)
    turn += ((inside ? y * .55 : 0) - turn) * ease(4)
    pressure += ((pressed ? 1.8 : inside ? .36 + speed : 0) - pressure) * ease(9)
    speed *= Math.exp(-dt * 4.5)

    // Ignore occluded-window / background timer stalls (>120ms) so tab
    // switches never falsely downgrade desktop particle fidelity.
    if (elapsed < 120) {
      sampleTime += elapsed
      if (++samples >= 45) {
        if (sampleTime / samples > 19 && level < counts.length - 1) {
          level++
          resize()
        }
        samples = sampleTime = 0
      }
    }
    draw()
    frame = requestAnimationFrame(tick)
  }

  function sync() {
    cancelAnimationFrame(frame)
    last = samples = sampleTime = 0
    if (running && !document.hidden && shader) frame = requestAnimationFrame(tick)
  }

  function move(event: PointerEvent) {
    if (!running) return
    const rect = canvas.getBoundingClientRect()
    const px = (event.clientX - rect.left) / rect.width - .5
    const py = .5 - (event.clientY - rect.top) / rect.height
    if (inside) speed = Math.min(1, speed + Math.hypot(px - targetX, py - targetY) * 2)
    else {
      x = px
      y = py
    }
    targetX = px
    targetY = py
    inside = true
  }

  const events = new AbortController()
  const options = { signal: events.signal }

  // Build volumetric target point clouds asynchronously in yielded slices.
  void buildTargets(
    `${import.meta.env.BASE_URL}media/cover.webp`,
    (layer, data) => {
      layerCache[layer] = data
      uploadLayer(layer, data)
    },
    events.signal,
  )

  track.addEventListener('play', () => {
    if (watching || desiredWork !== null) return
    if (track.currentTime < 6 || !echoedOnce) {
      echoedOnce = true
      startEchoAge = 0
    }
  }, options)

  video.addEventListener('seeked', () => {
    if (watching) dirty = true
  }, options)

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(video)
  window.addEventListener('resize', resize, options)
  function bindSurface(surface: HTMLElement) {
    surface.addEventListener('pointermove', move, options)
    surface.addEventListener('pointerdown', event => {
      if (!running) return
      move(event)
      pressed = true
      surface.setPointerCapture(event.pointerId)
    }, options)
    surface.addEventListener('lostpointercapture', event => {
      pressed = false
      if (event.pointerType !== 'mouse') inside = false
    }, options)
    surface.addEventListener('pointerleave', () => { inside = pressed = false }, options)
  }
  bindSurface(canvas)
  bindSurface(video)
  document.addEventListener('visibilitychange', sync, options)
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    shader = null
    dirty = true
    switching = false
    uploaded = -1
    film = 0
    exposureOwner = 'none'
    video.style.opacity = '0'
    workPrint.style.opacity = '0'
    canvas.classList.add('lost')
    sync()
  }, options)
  canvas.addEventListener('webglcontextrestored', () => {
    shader = compile(gl)
    if (shader) {
      for (let i = 0; i < TARGET_LAYERS; i++) {
        const cached = layerCache[i]
        if (cached) uploadLayer(i, cached)
      }
      if (displayedWork) {
        const cached = decodedImages.get(displayedWork.url)
        if (cached) uploadImageSource(cached)
      }
      canvas.classList.remove('lost')
      resize()
      sync()
    }
  }, options)
  sync()
  return {
    morph(target: MorphTarget) {
      manualTarget = target
    },
    previewWork(spec: WorkPreviewSpec | null) {
      desiredWork = spec
      if (!spec) {
        if (!running) workPrint.style.opacity = '0'
        return
      }
      if (!running) {
        applyWorkDom(spec)
        workPrint.style.opacity = '1'
        displayedWork = spec
        return
      }
      if (displayedWork && displayedWork.url !== spec.url && film >= 0.14) {
        workSwitchHold = 0.08
      }
      void loadWorkImage(spec.url)
    },
    preloadWork(urls: readonly string[]) {
      for (const url of urls) void loadWorkImage(url)
    },
    project(value: boolean) {
      watching = value
      switching = false
      if (videoFrame) video.cancelVideoFrameCallback(videoFrame)
      videoFrame = 0
      if (watching) {
        desiredWork = null
        displayedWork = null
        workPrint.style.opacity = '0'
        measureElement(video, true)
        dirty = true
        uploaded = -1
        if (video.requestVideoFrameCallback) videoFrame = video.requestVideoFrameCallback(onFrame)
      }
    },
    switchFilm() {
      if (!watching) return
      if (videoFrame) video.cancelVideoFrameCallback(videoFrame)
      videoFrame = 0
      dirty = true
      uploaded = -1
      switching = true
      switchHold = 0.16
      if (video.requestVideoFrameCallback) videoFrame = video.requestVideoFrameCallback(onFrame)
    },
    toggle(value: boolean) {
      running = value
      if (!running) {
        inside = pressed = false
        film = 0
        switching = false
        morph.fill(0)
        video.style.opacity = '0'
        if (desiredWork) {
          applyWorkDom(desiredWork)
          workPrint.style.opacity = '1'
        } else {
          workPrint.style.opacity = '0'
        }
        draw()
      }
      sync()
    },
    dispose() {
      watching = false
      desiredWork = null
      observer.disconnect()
      events.abort()
      cancelAnimationFrame(frame)
      if (videoFrame) video.cancelVideoFrameCallback(videoFrame)
      if (shader) {
        gl.deleteTexture(shader.image)
        gl.deleteTexture(shader.targets)
        gl.deleteProgram(shader.program)
      }
    },
  }
}
