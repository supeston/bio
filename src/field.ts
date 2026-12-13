import vertex from './grain.vert?raw'
import fragment from './grain.frag?raw'
import { createScore } from './score'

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
  if (!image) {
    gl.deleteProgram(program)
    return null
  }
  gl.bindTexture(gl.TEXTURE_2D, image)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  return {
    program, image,
    size: uniform('uSize'),
    time: uniform('uTime'),
    radius: uniform('uRadius'),
    tilt: uniform('uTilt'),
    touch: uniform('uTouch'),
    drive: uniform('uDrive'),
    bands: uniform('uBands'),
    form: uniform('uForm'),
    print: uniform('uPrint'),
    film: uniform('uFilm'),
  }
}

export function startField(canvas: HTMLCanvasElement, track: HTMLAudioElement, video: HTMLVideoElement, running: boolean) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' })
  if (!gl) return
  let shader = compile(gl)
  if (!shader) return

  const score = createScore(track)
  let watching = false
  let film = 0
  let uploaded = -1
  let dirty = true
  let videoFrame = 0
  let beat = 0

  // Decode the native movie once. The same frame supplies the photographic
  // core in the DOM and the pigment sampled by the particle vertices.
  function onFrame() {
    if (!watching) return
    dirty = true
    videoFrame = video.requestVideoFrameCallback(onFrame)
  }

  function updateFilm(dt: number) {
    if (!gl) return
    const ready = watching && video.readyState >= 2
    if (ready && (dirty || (!videoFrame && Math.abs(video.currentTime - uploaded) >= 1 / 30))) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)
      uploaded = video.currentTime
      dirty = false
    }
    const target = watching && uploaded >= 0 ? 1 : 0
    const previous = film
    film = target ? Math.min(1, film + dt * 1.25) : Math.max(0, film - dt * 1.55)
    if (film !== previous) {
      const reveal = Math.max(0, (film - .55) / .45)
      video.style.opacity = String(reveal * reveal * (3 - 2 * reveal))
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
    const bounds = canvas.getBoundingClientRect()
    const print = video.getBoundingClientRect()
    gl.uniform4f(shader.print,
      (print.left + print.width / 2 - bounds.left) / bounds.width - .5,
      .5 - (print.top + print.height / 2 - bounds.top) / bounds.height,
      print.width / bounds.width, print.height / bounds.height)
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
    gl.uniform1f(shader.film, film)
    gl.uniform3f(shader.tilt, tilt, turn, .042 * Math.sin(.23 * time) + .2 * tilt)
    gl.uniform3f(shader.touch, x, y, pressure)
    gl.drawArrays(gl.POINTS, 0, counts[level]!)
  }

  function tick(now: number) {
    const elapsed = last ? now - last : 16.67
    last = now
    const dt = Math.min(elapsed * .001, .05)
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    if (watching || film > 0) updateFilm(dt)
    if (!track.paused || score.playing > .0001) {
      score.sample(dt)
      // Keep the travelling wave locked to the kick grid, including after seeking.
      beat = (track.currentTime - .05) * 141 / 60
    }
    time += dt * (.75 + speed * .45 + score.flow)
    x += (targetX - x) * ease(11)
    y += (targetY - y) * ease(11)
    tilt += ((inside ? x * .4 : 0) - tilt) * ease(4)
    turn += ((inside ? y * .55 : 0) - turn) * ease(4)
    pressure += ((pressed ? 1.8 : inside ? .36 + speed : 0) - pressure) * ease(9)
    speed *= Math.exp(-dt * 4.5)

    sampleTime += elapsed
    if (++samples >= 45) {
      if (sampleTime / samples > 19 && level < counts.length - 1) {
        level++
        resize()
      }
      samples = sampleTime = 0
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
    uploaded = -1
    film = 0
    video.style.opacity = '0'
    canvas.classList.add('lost')
    sync()
  }, options)
  canvas.addEventListener('webglcontextrestored', () => {
    shader = compile(gl)
    if (shader) {
      canvas.classList.remove('lost')
      resize()
      sync()
    }
  }, options)
  sync()
  return {
    project(value: boolean) {
      watching = value
      if (videoFrame) video.cancelVideoFrameCallback(videoFrame)
      videoFrame = 0
      if (watching) {
        dirty = true
        uploaded = -1
        if (video.requestVideoFrameCallback) videoFrame = video.requestVideoFrameCallback(onFrame)
      }
    },
    toggle(value: boolean) {
      running = value
      if (!running) {
        inside = pressed = false
        film = 0
        video.style.opacity = '0'
        draw()
      }
      sync()
    },
    dispose() {
      watching = false
      observer.disconnect()
      events.abort()
      cancelAnimationFrame(frame)
      if (videoFrame) video.cancelVideoFrameCallback(videoFrame)
      if (shader) {
        gl.deleteTexture(shader.image)
        gl.deleteProgram(shader.program)
      }
    },
  }
}
