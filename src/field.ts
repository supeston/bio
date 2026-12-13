import vertex from './grain.vert?raw'
import fragment from './grain.frag?raw'
import pulse from './pulse.bin?url'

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
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  return {
    program,
    size: uniform('uSize'),
    time: uniform('uTime'),
    radius: uniform('uRadius'),
    tilt: uniform('uTilt'),
    touch: uniform('uTouch'),
    bass: uniform('uBass'),
  }
}

export function startField(canvas: HTMLCanvasElement, track: HTMLAudioElement, running: boolean) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' })
  if (!gl) return
  let shader = compile(gl)
  if (!shader) return

  // Track-specific bass envelope sampled at 25 Hz. Playback stays native on iOS.
  let envelope: Uint8Array | undefined
  void fetch(pulse).then(response => response.arrayBuffer()).then(data => {
    envelope = new Uint8Array(data)
  }).catch(reason => console.warn('Audio motion unavailable', reason))

  let frame = 0
  let last = 0
  let time = 0
  let bass = 0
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
    gl.uniform1f(shader.size, size)
    gl.uniform1f(shader.radius, Math.sqrt(counts[0] / count))
    draw()
  }

  function draw() {
    if (!gl || !shader) return
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform1f(shader.time, time)
    gl.uniform1f(shader.bass, bass)
    gl.uniform3f(shader.tilt, tilt, turn, .042 * Math.sin(.23 * time) + .2 * tilt)
    gl.uniform3f(shader.touch, x, y, pressure)
    gl.drawArrays(gl.POINTS, 0, counts[level]!)
  }

  function tick(now: number) {
    const elapsed = last ? now - last : 16.67
    last = now
    const dt = Math.min(elapsed * .001, .05)
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    const energy = track.paused ? 0 : (envelope?.[Math.floor(track.currentTime * 25)] ?? 0) / 255
    bass += (energy - bass) * ease(energy > bass ? 18 : 6)
    time += dt * (.75 + speed * .45 + bass * .5)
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
  canvas.addEventListener('pointermove', move, options)
  canvas.addEventListener('pointerdown', event => {
    move(event)
    pressed = true
    canvas.setPointerCapture(event.pointerId)
  }, options)
  canvas.addEventListener('lostpointercapture', event => {
    pressed = false
    if (event.pointerType !== 'mouse') inside = false
  }, options)
  canvas.addEventListener('pointerleave', () => { inside = pressed = false }, options)
  document.addEventListener('visibilitychange', sync, options)
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    shader = null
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
    toggle(value: boolean) {
      running = value
      if (!running) inside = pressed = false
      sync()
    },
    dispose() {
      observer.disconnect()
      events.abort()
      cancelAnimationFrame(frame)
      if (shader) gl.deleteProgram(shader.program)
    },
  }
}
