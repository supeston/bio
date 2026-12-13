import type { startField } from './field'

const DRAW = .95
const LOADED_RATE = 38
const LAUNCH = DRAW + Math.PI / (2 * LOADED_RATE)
const CARRY = .18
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
  return t < LAUNCH + .48 ? spring(t - LAUNCH, 13, 48, 0, -LOADED_RATE) : 0
}

function smoothstep(t: number) {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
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

  const x = mark.width * 48 / 467
  const y = mark.height * .1
  const dx = field.left + field.width / 2 - mark.left - x
  const dy = field.top + field.height / 2 - mark.top - y
  const lift = mark.top - viewport.top + y
  const right = (mark.right + viewport.right) / 2 - mark.left - x
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  // Clear the adjacent l on the upward kick, then turn into the stage.
  const launch = `M0 0 C ${lift * .12} ${-lift * .91}`
  path.setAttribute('d', portrait
    ? `${launch} ${right} ${-lift * .9} ${right} ${mark.height * .4} S ${right} ${dy * .7} ${dx} ${dy}`
    : `${launch} ${dx * .61} ${-lift * .76} ${dx} ${dy}`)
  const length = path.getTotalLength()
  // Transfer the string's peak speed to the much lighter drop. Give the
  // smaller portrait lettering extra leverage and account for wide screens.
  const kick = LOADED_RATE * letters[1]!.y
  const speed = Math.max(kick * (portrait ? 5.35 : 4.35), length * 2.4)
  const impactSpeed = 1.16 * speed
  const flight = 2 * length / (speed + impactSpeed)
  const acceleration = (impactSpeed - speed) / flight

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
  return {
    letters, path, length, speed, acceleration, flight, diameter: mark.height * .2,
    left, right: rightTravel, damping: -Math.log(fraction) / REBOUND,
  }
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
  const round = smoothstep((t / rig.flight - .035) / .39)
  const shutter = smoothstep(t / .075)
  const stretch = 1 + shutter * Math.min(2, speed * .015 / rig.diameter)
  const trail = (exposure: number, blur: number, alpha: number) =>
    `${-vx * exposure / stretch}px ${-vy * exposure / stretch}px ${blur}px -2px rgb(16 16 16 / ${shutter * alpha})`
  dot.style.transformOrigin = 'center'
  dot.style.borderRadius = `${50 * round}%`
  dot.style.filter = `blur(${shutter * Math.min(1.25, speed * .00038)}px)`
  dot.style.boxShadow = `${trail(.009, 3, .48)}, ${trail(.019, 5, .23)}`
  dot.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) rotate(${angle}rad) ` +
    `scale(${stretch}, ${1 / Math.sqrt(stretch)}) rotate(${-angle}rad) scaleX(${1 - round * 2 / 26})`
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
    function scheduleImpact() {
      const time = LAUNCH + rig.flight
      shell.style.setProperty('--impact', `${time}s`)
      shell.style.setProperty('--gather', `${time + CARRY}s`)
      return time
    }
    let impact = scheduleImpact()
    const observer = new ResizeObserver(() => {
      rig = measure(shell, word, glyphs)
      if (!hit) impact = scheduleImpact()
    })
    observer.observe(shell)
    observer.observe(word)
    signal.addEventListener('abort', () => {
      observer.disconnect()
      for (const el of [...glyphs, player, tape]) el.style.removeProperty('transform')
      dot.removeAttribute('style')
      shell.style.removeProperty('--gather')
      shell.style.removeProperty('--impact')
    }, { once: true })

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
        const velocity = fly(dot, rig, Math.min(rig.flight, t - LAUNCH))
        if (t >= impact) {
          hit = true
          dot.style.visibility = 'hidden'
          scene?.startEntrance(start + impact * 1000, now, velocity.vx, velocity.vy)
        }
      }
      const elapsed = Math.max(0, t - impact - CARRY)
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
