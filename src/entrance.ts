import type { startField } from './field'

const DRAW = .95
const LOADED_RATE = 22
const LAUNCH = DRAW + Math.PI / (2 * LOADED_RATE)
const FLIGHT = .74
const IMPACT = LAUNCH + FLIGHT
const GATHER = IMPACT + .26
const REBOUND = .28

// Exact solution of x'' + 2b x' + (b² + w²)x = 0 at frame time t.
function spring(t: number, b: number, w: number, x: number, v: number) {
  return Math.exp(-b * t) * (x * Math.cos(w * t) + (v + b * x) / w * Math.sin(w * t))
}

function tension(t: number) {
  if (t < DRAW) return 1 - (1 - t / DRAW) ** 2
  // The loaded string reaches maximum upward speed exactly at equilibrium.
  // The lighter string keeps that velocity when the dot leaves.
  if (t < LAUNCH) return Math.cos(LOADED_RATE * (t - DRAW))
  return t < LAUNCH + .54 ? spring(t - LAUNCH, 12, 38, 0, -LOADED_RATE) : 0
}

function measure(shell: HTMLElement, word: HTMLElement, glyphs: HTMLElement[]) {
  const mark = word.getBoundingClientRect()
  const field = shell.querySelector('.field')!.getBoundingClientRect()
  const viewport = shell.getBoundingClientRect()
  const portrait = viewport.width <= viewport.height
  const peak = Math.min(portrait ? 16 : 25, Math.max(12, mark.width * .044))
  const anchor = portrait ? 1.5 : 2
  const letters = glyphs.map((_, k) => {
    const u = k / (glyphs.length - 1)
    const phase = Math.PI * (u + .5 * u * (1 - u))
    return {
      x: -1.6 * Math.tanh(4 * (u - .38)),
      y: anchor + (peak - anchor) * Math.sin(phase),
      tilt: 4.6 * Math.cos(phase),
    }
  })

  // Include the dot's tangential velocity about the i's pivot at y=60.
  const i = letters[1]!
  const vx = -LOADED_RATE * (i.x + .4 * mark.height * i.tilt * Math.PI / 180)
  const vy = -LOADED_RATE * i.y
  const speed = Math.hypot(vx, vy)
  const x = mark.width * 48 / 467
  const y = mark.height * .1
  const dx = field.left + field.width / 2 - mark.left - x
  const dy = field.top + field.height / 2 - mark.top - y
  const lift = mark.top - viewport.top + y
  const right = (mark.right + viewport.right) / 2 - mark.left - x
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  const launch = `M0 0 C ${-lift * vx / vy} ${-lift}`
  path.setAttribute('d', portrait
    ? `${launch} ${right} ${-lift} ${right} ${mark.height * .4} S ${right} ${dy * .7} ${dx} ${dy}`
    : `${launch} ${dx * .63} ${-lift} ${dx} ${dy}`)
  const length = path.getTotalLength()
  const acceleration = 2 * (length - speed * FLIGHT) / (FLIGHT * FLIGHT)

  const links = shell.querySelectorAll<HTMLElement>('.social')
  for (let j = 1; j < links.length; j++) {
    const gap = links[j - 1]!.getBoundingClientRect().right - links[j]!.getBoundingClientRect().left
    links[j]!.style.setProperty('--seam', `${gap}px`)
  }

  const footer = shell.querySelector('footer')!.getBoundingClientRect()
  const player = shell.querySelector('.soundtrack')!.getBoundingClientRect().width
  const tape = shell.querySelector('.film')!.getBoundingClientRect().width
  const left = player + footer.left - viewport.left + 8
  const rightTravel = tape + viewport.right - footer.right + 8
  // At the first extremum the overshoot fraction is exp(-b * REBOUND).
  const gap = footer.width - player - tape
  const fraction = Math.max(.001, Math.min(.065, gap * .68 / (left + rightTravel)))
  return { letters, path, length, speed, acceleration, left, right: rightTravel, damping: -Math.log(fraction) / REBOUND }
}

type Rig = ReturnType<typeof measure>

function fly(dot: HTMLElement, rig: Rig, t: number) {
  // Parameterize by arc length, so curvature cannot brake the droplet.
  const distance = rig.speed * t + .5 * rig.acceleration * t * t
  const speed = rig.speed + rig.acceleration * t
  const p = rig.path.getPointAtLength(distance)
  const a = rig.path.getPointAtLength(Math.max(0, distance - .5))
  const b = rig.path.getPointAtLength(Math.min(rig.length, distance + .5))
  const angle = Math.atan2(b.y - a.y, b.x - a.x)
  const vx = speed * Math.cos(angle)
  const vy = speed * Math.sin(angle)
  const u = Math.max(0, Math.min(1, (t / FLIGHT - .3) / .4))
  const round = u * u * (3 - 2 * u)
  const stretch = Math.min(1, (speed - rig.speed) / 2200)
  dot.style.transformOrigin = 'center'
  dot.style.borderRadius = `${50 * round}%`
  dot.style.filter = `blur(${stretch * (1 + round) * .85}px)`
  dot.style.boxShadow = `${-vx * .005}px ${-vy * .005}px 5px -2px rgb(16 16 16 / ${round * .48})`
  dot.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) rotate(${angle}rad) scaleX(${1 + .26 * stretch}) rotate(${-angle}rad) scaleX(${1 - round * 2 / 26})`
  return { vx, vy }
}

export function prepareEntrance(shell: HTMLElement, scene: ReturnType<typeof startField>, reduced: boolean) {
  const events = new AbortController()
  const { signal } = events
  let frame = 0
  function finish() {
    if (signal.aborted) return
    events.abort()
    cancelAnimationFrame(frame)
    shell.dataset.entrance = 'done'
    scene?.finishEntrance()
  }

  if (reduced) {
    finish()
    return finish
  }
  shell.addEventListener('pointerdown', event => {
    // Keep the click on the pressed control if skipping moves it under the pointer.
    const control = event.target instanceof Element && event.target.closest('a, button')
    if (control && event.isTrusted) control.setPointerCapture(event.pointerId)
    finish()
  }, { signal, capture: true })
  shell.addEventListener('focusin', finish, { signal })

  function begin(start: number) {
    const word = shell.querySelector<HTMLElement>('.wordmark')!
    const glyphs = Array.from(word.querySelectorAll<HTMLElement>('.glyph'))
    const dot = word.querySelector<HTMLElement>('.ink-dot')!
    const player = shell.querySelector<HTMLElement>('.soundtrack')!
    const tape = shell.querySelector<HTMLElement>('.film')!
    let rig = measure(shell, word, glyphs)
    let hit = false
    const observer = new ResizeObserver(() => { rig = measure(shell, word, glyphs) })
    observer.observe(shell)
    observer.observe(word)
    signal.addEventListener('abort', () => {
      observer.disconnect()
      for (const el of [...glyphs, player, tape]) el.style.removeProperty('transform')
      dot.removeAttribute('style')
      shell.style.removeProperty('--gather')
      shell.style.removeProperty('--impact')
    }, { once: true })

    shell.style.setProperty('--impact', `${IMPACT}s`)
    shell.style.setProperty('--gather', `${GATHER}s`)
    shell.dataset.entrance = 'running'

    function animate(now: number) {
      const t = (now - start) / 1000
      const amplitude = tension(t)
      glyphs.forEach((glyph, k) => {
        const { x, y, tilt } = rig.letters[k]!
        const transform = `translate3d(${x * amplitude}px, ${y * amplitude}px, 0) rotate(${tilt * amplitude}deg)`
        glyph.style.transform = transform
        if (k === 1 && t < LAUNCH) dot.style.transform = transform
      })
      if (t >= LAUNCH && !hit) {
        const velocity = fly(dot, rig, Math.min(FLIGHT, t - LAUNCH))
        if (t >= IMPACT) {
          hit = true
          dot.style.visibility = 'hidden'
          scene?.startEntrance(start + IMPACT * 1000, now, velocity.vx, velocity.vy)
        }
      }
      const elapsed = Math.max(0, t - GATHER)
      const displacement = spring(elapsed, rig.damping, Math.PI / REBOUND, 1, 0)
      player.style.transform = `translate3d(${-rig.left * displacement}px, 0, 0)`
      tape.style.transform = `translate3d(${rig.right * displacement}px, 0, 0)`
      if (elapsed >= 1.06) finish()
      else frame = requestAnimationFrame(animate)
    }
    animate(start)
  }

  void Promise.allSettled([
    document.fonts.load('650 16px Manrope'),
    document.fonts.load('400 12px "IBM Plex Mono"'),
  ]).then(() => document.fonts.ready).then(() => {
    if (!signal.aborted) frame = requestAnimationFrame(begin)
  })
  return finish
}
