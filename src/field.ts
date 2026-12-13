import vertex from './grain.vert?raw'
import fragment from './grain.frag?raw'
import { soundtrack, type WorkOrientation } from './config'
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
  readonly signature: number
  readonly orientation: WorkOrientation
  readonly alt: string
  readonly width: number
  readonly height: number
}

const counts = [840000, 515000, 312000, 190000, 105000, 58000] as const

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
  const previous = gl.createTexture()
  const cover = gl.createTexture()
  const targets = gl.createTexture()
  if (!image || !targets || !cover || !previous) {
    if (previous) gl.deleteTexture(previous)
    if (cover) gl.deleteTexture(cover)
    if (image) gl.deleteTexture(image)
    if (targets) gl.deleteTexture(targets)
    gl.deleteProgram(program)
    return null
  }

  for (const [unit, texture] of [[0, image], [2, cover], [3, previous]] as const) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  }
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, targets)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA16UI, TARGET_DIM, TARGET_DIM, TARGET_LAYERS, 0,
    gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, new Uint16Array(TARGET_DIM * TARGET_DIM * TARGET_LAYERS * 4))

  const uniform = (name: string) => gl.getUniformLocation(program, name)
  gl.uniform1i(uniform('uImage'), 0)
  gl.uniform1i(uniform('uTargets'), 1)
  gl.uniform1i(uniform('uCover'), 2)
  gl.uniform1i(uniform('uPrevious'), 3)

  return {
    program, image, targets, cover, previous,
    size: uniform('uSize'),
    time: uniform('uTime'),
    coverPhase: uniform('uCoverPhase'),
    radius: uniform('uRadius'),
    tilt: uniform('uTilt'),
    touch: uniform('uTouch'),
    pulse: uniform('uPulse'),
    stage: uniform('uStage'),
    gestures: uniform('uGestures[0]'),
    bands: uniform('uBands'),
    morph: uniform('uMorph'),
    print: uniform('uPrint'),
    film: uniform('uFilm'),
    bend: uniform('uBend'),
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

  const score = createScore(track, video)
  let watching = false
  let film = 0
  let workTone = 0
  let uploaded = -1
  let dirty = true
  let videoFrame = 0
  let pendingReel = false
  let exchange = 1
  let bend = 0, bendPhase = 0
  const gestures = new Float32Array(7)
  let desiredWork: WorkPreviewSpec | null = null
  let displayedWork: WorkPreviewSpec | null = null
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
  const cover = new Image()
  function uploadCover() {
    if (!gl || !shader || !cover.naturalWidth) return
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, shader.cover)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cover)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    readyLayers[0] = 1
    staticMorph()
  }
  cover.onload = uploadCover
  cover.src = import.meta.env.BASE_URL + soundtrack.cover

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

  // Keep the last decoded image resident during a handoff. A second change
  // mid-flight starts at the dominant texture and the current deformed bounds.
  function exchangeImage(source: TexImageSource) {
    if (!gl || !shader) return
    if (exchange >= .5) {
      const older = shader.previous
      shader.previous = shader.image
      shader.image = older
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(gl.TEXTURE_2D, shader.previous)
    }
    uploadImageSource(source)
    exchange = film > .01 ? 0 : 1
  }

  function smooth(value: number) {
    const u = Math.min(1, Math.max(0, value))
    return u * u * (3 - 2 * u)
  }

  function updateExposure(dt: number) {
    if (watching) {
      if (video.readyState >= 2 && !video.seeking &&
        (dirty || (!videoFrame && Math.abs(video.currentTime - uploaded) >= 1 / 30))) {
        if (pendingReel) exchangeImage(video)
        else uploadImageSource(video)
        pendingReel = false
        uploaded = video.currentTime
        dirty = false
        workTone = 0
      }
      if (uploaded >= 0) film = Math.min(1, film + dt / .66)
    } else if (desiredWork) {
      const image = decodedImages.get(desiredWork.url)
      if (image && desiredWork.url !== displayedWork?.url) {
        applyWorkDom(desiredWork)
        measureElement(workPrint, film < .01)
        exchangeImage(image)
        displayedWork = desiredWork
        workTone = 1
      }
      if (displayedWork) film = Math.min(1, film + dt / .48)
    } else {
      film = Math.max(0, film - dt / (workTone ? .42 : .56))
      if (!film) {
        displayedWork = null
        exchange = 1
      }
    }

    if (!pendingReel) exchange = Math.min(1, exchange + dt / (workTone ? .46 : .54))
    // Preserve deformation and phase across interrupted sweeps, even if the
    // source texture changes on three successive animation frames.
    const amplitude = Math.sin(Math.PI * exchange)
    bend = Math.max(amplitude, bend * Math.exp(-dt * 16))
    bendPhase += (exchange - bendPhase) * (1 - Math.exp(-dt * 24))
    const reveal = smooth((film - .53) / .47) * smooth((exchange - .56) / .44)
    video.style.opacity = String(workTone || pendingReel ? 0 : reveal)
    workPrint.style.opacity = String(workTone ? reveal : 0)

    if (workTone) {
      for (let i = 0; i < gestures.length; i++) {
        const goal = Number(i === displayedWork?.signature)
        gestures[i] = gestures[i]! + (goal - gestures[i]!) * (1 - Math.exp(-dt * 34))
      }
    }
  }

  function updateMorph(alpha: number) {
    // Keep the underlying sculpture intact as the projection develops over
    // it, so closing a print can return directly to the playing record.
    const playing = !track.paused && !track.ended
    const target = manualTarget !== 'none' && !watching && !desiredWork
      ? manualTarget : playing ? 'cover' : 'none'
    const index = target === 'none' ? -1 : targetIndex[target]
    for (let i = 0; i < morph.length; i++) {
      const goal = Number(i === index && !!readyLayers[i])
      const next = morph[i]! + (goal - morph[i]!) * alpha
      morph[i] = Math.abs(goal - next) < .0002 ? goal : next
    }
  }

  function staticMorph() {
    if (running) return
    updateMorph(1)
    draw()
  }

  let frame = 0
  let last = 0
  let time = 0
  let coverPhase = 0
  let beatEnvelope = 0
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
    measureElement(!watching && (desiredWork || displayedWork) ? workPrint : video, true)
    const portrait = matchMedia('(max-aspect-ratio: 1/1)').matches
    const span = Math.min(.6, (portrait ? .83 : .405) * innerWidth / canvas.clientWidth)
    const offset = ((portrait ? .5 : .735) * innerWidth - canvas.getBoundingClientRect().left) / canvas.clientWidth - .5
    gl.uniform3f(shader.stage, offset, portrait ? -.012 : .025, span)
    gl.uniform1f(shader.size, size)
    gl.uniform1f(shader.radius, Math.sqrt(counts[0] / count))
    draw()
  }

  function draw() {
    if (!gl || !shader) return
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform1f(shader.time, time)
    gl.uniform1f(shader.coverPhase, coverPhase)
    gl.uniform1f(shader.pulse, beatEnvelope)
    gl.uniform4fv(shader.bands, score.bands)
    gl.uniform1fv(shader.gestures, gestures)
    gl.uniform4fv(shader.morph, morph)
    gl.uniform4fv(shader.print, currentPrint)
    gl.uniform4f(shader.film, film, workTone, pendingReel ? -1 : exchange, score.filmLevel)
    gl.uniform2f(shader.bend, bend, bendPhase)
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
    score.sample(dt, watching)
    updateMorph(ease(10))
    const baseSpeed = .75 + speed * .45
    const beatTarget = score.kick
    beatEnvelope += (beatTarget - beatEnvelope) * ease(beatTarget > beatEnvelope ? 24 : 11)
    time += dt * baseSpeed
    coverPhase += dt * (baseSpeed + beatEnvelope * 3.6)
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
    (layer, data) => {
      layerCache[layer] = data
      uploadLayer(layer, data)
      staticMorph()
    },
    events.signal,
  )

  track.addEventListener('play', staticMorph, options)
  track.addEventListener('pause', staticMorph, options)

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
    pendingReel = false
    uploaded = -1
    film = 0
    exchange = 1
    video.style.opacity = '0'
    workPrint.style.opacity = '0'
    canvas.classList.add('lost')
    sync()
  }, options)
  canvas.addEventListener('webglcontextrestored', () => {
    shader = compile(gl)
    if (shader) {
      uploadCover()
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
      staticMorph()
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
        displayedWork = null
        return
      }
      void loadWorkImage(spec.url)
    },
    preloadWork(urls: readonly string[]) {
      for (const url of urls) void loadWorkImage(url)
    },
    project(value: boolean) {
      watching = value
      pendingReel = false
      if (videoFrame) video.cancelVideoFrameCallback(videoFrame)
      videoFrame = 0
      if (watching) {
        desiredWork = null
        pendingReel = film > .01
        displayedWork = null
        workPrint.style.opacity = '0'
        measureElement(video, !pendingReel)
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
      video.style.opacity = '0'
      pendingReel = true
      if (video.requestVideoFrameCallback) videoFrame = video.requestVideoFrameCallback(onFrame)
    },
    toggle(value: boolean) {
      running = value
      if (!running) {
        inside = pressed = false
        beatEnvelope = 0
        film = 0
        pendingReel = false
        updateMorph(1)
        displayedWork = null
        video.style.opacity = '0'
        if (desiredWork) {
          applyWorkDom(desiredWork)
          workPrint.style.opacity = '1'
        } else {
          workPrint.style.opacity = '0'
        }
        draw()
      }
      if (running) {
        if (desiredWork) void loadWorkImage(desiredWork.url)
        dirty = true
      }
      sync()
    },
    dispose() {
      watching = false
      desiredWork = null
      observer.disconnect()
      cover.onload = null
      events.abort()
      cancelAnimationFrame(frame)
      if (videoFrame) video.cancelVideoFrameCallback(videoFrame)
      if (shader) {
        gl.deleteTexture(shader.cover)
        gl.deleteTexture(shader.previous)
        gl.deleteTexture(shader.image)
        gl.deleteTexture(shader.targets)
        gl.deleteProgram(shader.program)
      }
    },
  }
}
