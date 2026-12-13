import vertex from './grain.vert?raw'
import fragment from './grain.frag?raw'
import { soundtrack, type WorkOrientation } from './config'
import { createScore } from './score'
import {
  buildTargets,
  TARGET_DIM,
  TARGET_LAYERS,
  TARGET_POINTS,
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

export interface ProjectionSlotDom {
  readonly layer: HTMLDivElement
  readonly poster: HTMLImageElement
  readonly video: HTMLVideoElement
}

export interface ProjectionRig {
  readonly stage: HTMLDivElement
  readonly slots: readonly [ProjectionSlotDom, ProjectionSlotDom]
}

export interface FilmSwitchOptions {
  readonly fromSlot: 0 | 1
  readonly toSlot: 0 | 1
  readonly direction: -1 | 1
  readonly posterUrl: string
  readonly resumeExisting: boolean
  readonly onSettled: () => void
}

function tapeState(phase: number) {
  return { phase, level: 0, blend: 0, poster: false, live: false, loading: true }
}

const counts = [840000, 515000, 312000, 190000, 105000, 58000] as const
const SLIDE_DURATION = .48
const SLIDE_K = 5.8
const SLIDE_NORM = 1 - (1 + SLIDE_K) * Math.exp(-SLIDE_K)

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

  const texIn = gl.createTexture()
  const texOut = gl.createTexture()
  const posters = [gl.createTexture(), gl.createTexture()] as const
  const cover = gl.createTexture()
  const targets = gl.createTexture()
  if (!texIn || !targets || !cover || !texOut || !posters[0] || !posters[1]) {
    for (const texture of posters) gl.deleteTexture(texture)
    if (texOut) gl.deleteTexture(texOut)
    if (cover) gl.deleteTexture(cover)
    if (texIn) gl.deleteTexture(texIn)
    if (targets) gl.deleteTexture(targets)
    gl.deleteProgram(program)
    return null
  }

  for (const [unit, texture] of [[0, texIn], [2, cover], [3, texOut], [4, posters[0]], [5, posters[1]]] as const) {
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
  gl.uniform1i(uniform('uTargets'), 1)
  gl.uniform1i(uniform('uCover'), 2)
  gl.uniform1i(uniform('uTexOut'), 3)

  return {
    program, texIn, targets, cover, texOut, posters,
    size: uniform('uSize'),
    viewScale: uniform('uViewScale'),
    entrance: uniform('uEntrance'),
    impactVel: uniform('uImpactVel'),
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
    tape: uniform('uTape'),
    poster: uniform('uPoster'),
    source: uniform('uTexIn'),
    film: uniform('uFilm'),
    bend: uniform('uBend'),
  }
}

export function startField(
  canvas: HTMLCanvasElement,
  track: HTMLAudioElement,
  projection: ProjectionRig,
  workPrint: HTMLImageElement,
  running: boolean,
) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' })
  if (!gl) return
  let shader = compile(gl)
  if (!shader) return

  const field = canvas.parentElement!
  const shell = field.parentElement!
  const portrait = matchMedia('(max-aspect-ratio: 1/1)')
  let impactTime: number | null = null
  const impactVel = new Float32Array(2)
  let burst = running ? -1 : 1
  let activeSlot: 0 | 1 = 0
  let outgoingSlot: 0 | 1 = 1
  const score = createScore(track, () => projection.slots[activeSlot].video)
  let watching = false
  let film = 0
  let workTone = 0
  let lastVideoTime = -1
  let presentedTime = -1
  const tapes = { 0: tapeState(0), 1: tapeState(0) }
  let inPosterUrl = ''
  let videoFrame = 0
  let videoFrameTarget: HTMLVideoElement | null = null
  let exchange = 1
  let bend = 0, bendPhase = 0
  const gestures = new Float32Array(7)
  let desiredWork: WorkPreviewSpec | null = null
  let displayedWork: WorkPreviewSpec | null = null
  const decodedImages = new Map<string, HTMLImageElement>()
  const loadingImages = new Map<string, Promise<HTMLImageElement | null>>()

  // Current & target print bounds in the square artwork's space [cx, cy, w, h].
  const currentPrint = new Float32Array([0, 0, 0.5, 0.5])
  const targetPrint = new Float32Array([0, 0, 0.5, 0.5])
  let printReady = false
  let fieldSize = 1
  let travelPx = 0

  // Synchronized directional Tape clip-switch state (DOM + WebGL lockstep).
  let slideActive = false
  let slideElapsed = 0
  let outStartOffset = 0, outEndOffset = -1
  let outStartScale = 1, outEndScale = .88
  let inStartOffset = 1, inEndOffset = 0
  let inStartScale = .88, inEndScale = 1
  let curOutOffset = 0, curOutScale = 1
  let curInOffset = 0, curInScale = 1
  const transforms = [new Float32Array([0, 0, 1]), new Float32Array([0, 0, 1])] as const
  let onSettled: (() => void) | undefined
  let settledReveal = -1
  let settledSlot = -1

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

  function loadImage(url: string): Promise<HTMLImageElement | null> {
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
    const bounds = field.getBoundingClientRect()
    const print = el.getBoundingClientRect()
    if (bounds.width <= 0 || bounds.height <= 0 || print.width <= 0 || print.height <= 0) return
    fieldSize = bounds.width
    if (el === projection.stage) {
      // The 100dvh shell clips both layers. innerHeight can include browser chrome.
      const viewport = shell.getBoundingClientRect()
      const cx = print.left + print.width / 2
      const cy = print.top + print.height / 2
      // Move the whole clipped fringe beyond the viewport before retiring it.
      travelPx = portrait.matches
        ? Math.max(cx - viewport.left, viewport.right - cx) + .85 * Math.max(cx - bounds.left, bounds.right - cx)
        : Math.max(cy - viewport.top, viewport.bottom - cy) + .88 * Math.max(cy - bounds.top, bounds.bottom - cy)
    }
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

  function uploadTexIn(source: TexImageSource) {
    if (!gl || !shader) return
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, shader.texIn)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  }

  function swapFilmTextures() {
    if (!gl || !shader) return
    const older = shader.texOut
    shader.texOut = shader.texIn
    shader.texIn = older
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, shader.texOut)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, shader.texIn)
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

  function cancelVideoFrame() {
    if (videoFrame && videoFrameTarget?.cancelVideoFrameCallback) {
      videoFrameTarget.cancelVideoFrameCallback(videoFrame)
    }
    videoFrame = 0
    videoFrameTarget = null
    presentedTime = lastVideoTime = -1
  }

  // Decode the native movie once. The same frame supplies the photographic
  // core in the DOM and the pigment sampled by the particle vertices.
  function watchActiveVideoFrame() {
    cancelVideoFrame()
    const video = projection.slots[activeSlot].video
    if (!watching || !video.requestVideoFrameCallback) return
    videoFrameTarget = video
    const onFrame: VideoFrameRequestCallback = (_, metadata) => {
      if (!watching || video !== projection.slots[activeSlot].video) return
      presentedTime = metadata.mediaTime
      videoFrame = video.requestVideoFrameCallback(onFrame)
    }
    videoFrame = video.requestVideoFrameCallback(onFrame)
  }

  // Keep the last decoded image resident during a Work handoff.
  function exchangeWorkImage(source: TexImageSource) {
    if (!gl || !shader) return
    if (exchange >= .5) swapFilmTextures()
    uploadTexIn(source)
    exchange = film > .01 ? 0 : 1
  }

  function smooth(value: number) {
    const u = Math.min(1, Math.max(0, value))
    return u * u * (3 - 2 * u)
  }

  function resetSlotLayers(activeOpacity: number) {
    const activeLayer = projection.slots[activeSlot].layer
    const otherLayer = projection.slots[outgoingSlot].layer
    activeLayer.style.transform = 'translate3d(0px, 0px, 0) scale(1)'
    activeLayer.style.opacity = String(activeOpacity)
    otherLayer.style.transform = 'translate3d(0px, 0px, 0) scale(1)'
    otherLayer.style.opacity = '0'
    transforms[activeSlot].set([0, 0, 1])
    settledReveal = activeOpacity
    settledSlot = activeSlot
  }

  function placeSlot(slot: 0 | 1, offset: number, scale: number, opacity: number) {
    const distance = offset * travelPx
    const tx = portrait.matches ? distance : 0
    const ty = portrait.matches ? 0 : distance
    const layer = projection.slots[slot].layer
    layer.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`
    layer.style.opacity = String(opacity)

    // Use the same transform about the measured stage center, without print easing.
    const transform = transforms[slot]
    transform[0] = tx / fieldSize
    transform[1] = -ty / fieldSize
    transform[2] = scale
  }

  function applySlideFrame(u: number, reveal: number) {
    const t = SLIDE_K * u
    const p = (1 - (1 + t) * Math.exp(-t)) / SLIDE_NORM
    curOutOffset = outStartOffset + (outEndOffset - outStartOffset) * p
    curOutScale = outStartScale + (outEndScale - outStartScale) * p
    curInOffset = inStartOffset + (inEndOffset - inStartOffset) * p
    curInScale = inStartScale + (inEndScale - inStartScale) * p

    placeSlot(outgoingSlot, curOutOffset, curOutScale, reveal * (1 - .16 * p))
    placeSlot(activeSlot, curInOffset, curInScale, reveal * (.84 + .16 * p))
    settledReveal = -1
  }

  function prepareTape(slot: 0 | 1, url: string) {
    const state = tapeState(time)
    tapes[slot] = state
    const bind = (image: HTMLImageElement | null) => {
      if (!gl || !shader || tapes[slot] !== state) return
      state.loading = false
      if (!image || state.live) return
      gl.activeTexture(gl.TEXTURE4 + slot)
      gl.bindTexture(gl.TEXTURE_2D, shader.posters[slot])
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      state.poster = true
    }
    const cached = decodedImages.get(url)
    if (cached) bind(cached)
    else {
      const poster = projection.slots[slot].poster
      void poster.decode().then(() => bind(poster), () => bind(null))
    }
  }

  function finishSlide() {
    slideActive = false
    const play = onSettled
    onSettled = undefined
    play?.()
  }

  function updateExposure(dt: number) {
    if (watching) {
      const active = projection.slots[activeSlot]
      const video = active.video
      const state = tapes[activeSlot]
      const stamp = videoFrameTarget ? presentedTime : video.currentTime
      const decoded = !slideActive && stamp >= 0 && video.readyState >= 2 && !video.seeking && video.videoWidth > 0
      const playing = decoded && !video.paused && stamp > 0
      // The files themselves include black lead-in frames. Hold the matching
      // poster through those frames, then blend in presented video only.
      if (
        decoded && (state.live || (playing && stamp >= .2)) &&
        (videoFrameTarget ? stamp !== lastVideoTime : Math.abs(stamp - lastVideoTime) >= 1 / 30)
      ) {
        uploadTexIn(video)
        state.live = true
        lastVideoTime = stamp
        if (active.layer.dataset.ready !== 'true') active.layer.dataset.ready = 'true'
      }
      if (playing) {
        if (state.live) state.blend = state.poster ? Math.min(1, state.blend + dt / .16) : 1
        state.phase += dt * (.75 + speed * .45)
        state.level += (score.filmLevel - state.level) * (1 - Math.exp(-dt * 18))
      }
      if (state.poster || state.live) film = Math.min(1, film + dt / .66)
    } else if (desiredWork) {
      const image = decodedImages.get(desiredWork.url)
      if (image && desiredWork.url !== displayedWork?.url) {
        applyWorkDom(desiredWork)
        measureElement(workPrint, film < .01)
        exchangeWorkImage(image)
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

    if (workTone) {
      exchange = Math.min(1, exchange + dt / .46)
      // Preserve deformation and phase across interrupted sweeps, even if the
      // source texture changes on three successive animation frames.
      const amplitude = Math.sin(Math.PI * exchange)
      bend = Math.max(amplitude, bend * Math.exp(-dt * 16))
      bendPhase += (exchange - bendPhase) * (1 - Math.exp(-dt * 24))
      const reveal = smooth((film - .53) / .47) * smooth((exchange - .56) / .44)
      workPrint.style.opacity = String(reveal)
      if (settledReveal !== 0) resetSlotLayers(0)
      for (let i = 0; i < gestures.length; i++) {
        const goal = Number(i === displayedWork?.signature)
        gestures[i] = gestures[i]! + (goal - gestures[i]!) * (1 - Math.exp(-dt * 34))
      }
    } else {
      workPrint.style.opacity = '0'
      const reveal = smooth((film - .53) / .47)
      if (slideActive) {
        const incoming = tapes[activeSlot]
        if (!incoming.loading && (film === 1 || !incoming.poster)) slideElapsed += dt
        const u = Math.min(1, slideElapsed / SLIDE_DURATION)
        applySlideFrame(u, reveal)
        if (u >= 1) {
          resetSlotLayers(reveal)
          finishSlide()
        }
      } else {
        if (settledReveal !== reveal || settledSlot !== activeSlot) {
          resetSlotLayers(reveal)
        }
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
    const bounds = canvas.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const ratio = Math.min(
      Math.min(2, Math.max(1.45, devicePixelRatio)) * Math.pow(.9, level),
      2048 / Math.max(bounds.width, bounds.height),
    )
    const width = Math.round(bounds.width * ratio)
    const height = Math.round(bounds.height * ratio)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    gl.viewport(0, 0, width, height)
    measureElement(!watching && (desiredWork || displayedWork) ? workPrint : projection.stage, true)
    if (slideActive) applySlideFrame(Math.min(1, slideElapsed / SLIDE_DURATION), smooth((film - .53) / .47))
    const span = Math.min(.6, (portrait.matches ? .83 : .405) * innerWidth / fieldSize)
    const offset = ((portrait.matches ? .5 : .735) * innerWidth - field.getBoundingClientRect().left) / fieldSize - .5
    gl.uniform3f(shader.stage, offset, portrait.matches ? -.012 : .025, span)
    gl.uniform2f(shader.viewScale, fieldSize / bounds.width, fieldSize / bounds.height)
    gl.uniform1f(shader.size, fieldSize * ratio)
    gl.uniform1f(shader.radius, Math.sqrt(counts[0] / counts[level]!))
    draw()
  }

  function draw() {
    if (!gl || !shader || !printReady || burst < 0) return
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform1f(shader.entrance, burst)
    if (burst < 1) gl.uniform2fv(shader.impactVel, impactVel)
    gl.uniform1f(shader.time, time)
    gl.uniform1f(shader.coverPhase, coverPhase)
    gl.uniform1f(shader.pulse, beatEnvelope)
    gl.uniform4fv(shader.bands, score.bands)
    gl.uniform1fv(shader.gestures, gestures)
    gl.uniform4fv(shader.morph, morph)
    gl.uniform4fv(shader.print, currentPrint)
    gl.uniform2f(shader.bend, bend, bendPhase)
    gl.uniform3f(shader.tilt, tilt, turn, .042 * Math.sin(.23 * time) + .2 * tilt)
    gl.uniform3f(shader.touch, x, y, pressure)
    // Launch one 256² cloud, restoring the adaptive density as it regroups.
    const count = counts[level]!
    const density = smooth((burst - .21) / .57)
    const points = Math.round(TARGET_POINTS + (count - TARGET_POINTS) * density)
    if (film > 0 && !workTone) {
      if (slideActive) drawTape(outgoingSlot, points)
      drawTape(activeSlot, points)
    } else {
      gl.uniform1i(shader.source, 0)
      gl.uniform4f(shader.film, film, workTone, exchange, score.filmLevel)
      gl.drawArrays(gl.POINTS, 0, points)
    }
  }

  function drawTape(slot: 0 | 1, points: number) {
    if (!gl || !shader) return
    const state = tapes[slot]
    if (!state.poster && !state.live) return
    const transform = transforms[slot]
    gl.uniform1i(shader.source, slot === activeSlot ? 0 : 3)
    gl.uniform1i(shader.poster, 4 + slot)
    gl.uniform4f(shader.tape, transform[0]!, transform[1]!, transform[2]!, state.phase)
    gl.uniform4f(shader.film, film, 0, smooth(state.blend), state.level)
    gl.drawArrays(gl.POINTS, 0, points)
  }

  function tick(now: number) {
    if (impactTime !== null) {
      burst = Math.min(1, Math.max(0, (now - impactTime) / 1000))
      if (burst === 1) impactTime = null
    }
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
    if (burst >= .18) updateMorph(ease(10))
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
    if (slideActive || (watching && tapes[activeSlot].blend < 1)) {
      samples = sampleTime = 0
    } else if (elapsed < 120) {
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
    if (running && !document.hidden && shader && (burst >= 0 || impactTime !== null)) frame = requestAnimationFrame(tick)
  }

  function move(event: PointerEvent) {
    if (!running) return
    const rect = field.getBoundingClientRect()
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

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(shell)
  observer.observe(projection.stage)
  window.addEventListener('resize', resize, options)
  window.visualViewport?.addEventListener('resize', resize, options)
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
  bindSurface(field)
  bindSurface(projection.stage)
  document.addEventListener('visibilitychange', sync, options)
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    shader = null
    finishSlide()
    film = 0
    exchange = 1
    resetSlotLayers(0)
    workPrint.style.opacity = '0'
    field.classList.add('lost')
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
        if (cached) uploadTexIn(cached)
      } else if (watching) {
        prepareTape(activeSlot, inPosterUrl)
      }
      field.classList.remove('lost')
      resize()
      sync()
    }
  }, options)
  sync()
  return {
    startEntrance(impact: number, now: number, vx: number, vy: number) {
      impactTime = impact
      resize()
      // CSS px/s to artwork widths/s with the WebGL y-axis pointing up.
      impactVel[0] = vx / fieldSize
      impactVel[1] = -vy / fieldSize
      if (running && shader && !document.hidden) tick(now)
    },
    finishEntrance() {
      if (burst === 1) return
      impactTime = null
      burst = 1
      draw()
      sync()
    },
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
      void loadImage(spec.url)
    },
    preloadWork(urls: readonly string[]) {
      for (const url of urls) void loadImage(url)
    },
    preloadFilms(urls: readonly string[]) {
      for (const url of urls) void loadImage(url)
    },
    isSliding() {
      return slideActive
    },
    project(value: boolean, slot?: 0 | 1, posterUrl?: string) {
      watching = value
      cancelVideoFrame()
      if (watching) {
        activeSlot = slot ?? activeSlot
        outgoingSlot = (1 - activeSlot) as 0 | 1
        inPosterUrl = posterUrl ?? inPosterUrl
        const fromWork = workTone > .5 && film > .01
        if (fromWork) film = .2
        desiredWork = null
        displayedWork = null
        workTone = 0
        exchange = 1
        bend = 0
        bendPhase = 0
        slideActive = false
        workPrint.style.opacity = '0'
        measureElement(projection.stage, !fromWork)
        prepareTape(activeSlot, inPosterUrl)
        resetSlotLayers(running ? smooth((film - .53) / .47) : 1)
        if (running) watchActiveVideoFrame()
      } else {
        if (slideActive) film = Math.min(film, .52)
        slideActive = false
        onSettled = undefined
        if (!running) {
          film = 0
          resetSlotLayers(0)
        } else {
          resetSlotLayers(smooth((film - .53) / .47))
        }
      }
    },
    switchFilm(opts: FilmSwitchOptions) {
      if (!watching) return
      cancelVideoFrame()
      measureElement(projection.stage, true)
      // Keep exactly the texture used by the last draw, even mid-blend.
      swapFilmTextures()

      const minScale = portrait.matches ? .85 : .88
      const wasSliding = slideActive
      const prevInOffset = wasSliding ? curInOffset : 0
      const prevInScale = wasSliding ? curInScale : 1
      const prevOutOffset = wasSliding ? curOutOffset : -opts.direction
      const prevOutScale = wasSliding ? curOutScale : minScale

      outgoingSlot = opts.fromSlot
      activeSlot = opts.toSlot
      inPosterUrl = opts.posterUrl
      workTone = 0
      exchange = 1
      bend = 0
      bendPhase = 0

      if (!opts.resumeExisting) prepareTape(activeSlot, opts.posterUrl)
      onSettled = opts.onSettled

      if (!running || !shader) {
        resetSlotLayers(1)
        finishSlide()
        return
      }

      outStartOffset = prevInOffset
      outStartScale = prevInScale
      outEndOffset = -opts.direction
      outEndScale = minScale
      if (wasSliding && opts.resumeExisting) {
        inStartOffset = prevOutOffset
        inStartScale = prevOutScale
      } else {
        inStartOffset = opts.direction
        inStartScale = minScale
      }
      inEndOffset = 0
      inEndScale = 1

      slideActive = true
      slideElapsed = 0
      applySlideFrame(0, smooth((film - .53) / .47))
      watchActiveVideoFrame()
    },
    toggle(value: boolean) {
      running = value
      if (!running) {
        inside = pressed = false
        beatEnvelope = 0
        film = 0
        finishSlide()
        cancelVideoFrame()
        updateMorph(1)
        displayedWork = null
        resetSlotLayers(watching ? 1 : 0)
        if (desiredWork) {
          applyWorkDom(desiredWork)
          workPrint.style.opacity = '1'
        } else {
          workPrint.style.opacity = '0'
        }
        draw()
      }
      if (running) {
        if (desiredWork) void loadImage(desiredWork.url)
        if (watching) {
          watchActiveVideoFrame()
        }
      }
      sync()
    },
    dispose() {
      watching = false
      desiredWork = null
      slideActive = false
      observer.disconnect()
      cover.onload = null
      events.abort()
      cancelAnimationFrame(frame)
      cancelVideoFrame()
      if (shader) {
        for (const texture of shader.posters) gl.deleteTexture(texture)
        gl.deleteTexture(shader.cover)
        gl.deleteTexture(shader.texOut)
        gl.deleteTexture(shader.texIn)
        gl.deleteTexture(shader.targets)
        gl.deleteProgram(shader.program)
      }
    },
  }
}
