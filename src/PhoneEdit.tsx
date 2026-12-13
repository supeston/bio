import { useEffect, useRef, type MouseEvent } from 'react'

const media = import.meta.env.BASE_URL + 'media/'
const revealEnd = .25
const handoff = 1.05
const crossfade = .09
const finale = 14.3
// Half-coverage edges, including the buttons. Frames 63 and 75 are stationary.
const frame = { width: 1920, height: 1440 }
const target = { x: 44, y: 40, width: 876, height: 1366 }
const cutout = { x: 7, y: 9, width: 574, height: 896 }
const camera = { x: 294.5, y: 218, width: 452, height: 333 }

// The flat corner decodes to #cbcbcb in FFmpeg. Some video renderers
// round the same limited-range luma (191) up to #ccc.
function sampleGrey(film: HTMLVideoElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d')
  if (!ctx) return 203
  ctx.drawImage(film, 0, 0, 1, 1, 0, 0, 1, 1)
  return ctx.getImageData(0, 0, 1, 1).data[0]!
}

function ease(t: number) {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}

function measure(glyph: HTMLElement, screen: HTMLVideoElement) {
  const letter = glyph.querySelector('path')!.getBoundingClientRect()
  const box = screen.getBoundingClientRect()
  const scale = Math.min(box.width / frame.width, box.height / frame.height)
  const startX = letter.width / camera.width
  const startY = letter.height / camera.height
  const endX = scale * target.width / cutout.width
  const endY = scale * target.height / cutout.height
  return {
    from: [
      letter.left + letter.width / 2 - camera.x * startX - box.left,
      letter.top + letter.height / 2 - camera.y * startY - box.top,
      startX, startY,
    ],
    to: [
      (box.width - frame.width * scale) / 2 + target.x * scale - cutout.x * endX,
      (box.height - frame.height * scale) / 2 + target.y * scale - cutout.y * endY,
      endX, endY,
    ],
  }
}

export function usePhoneEdit(pauseMedia: () => (() => void) | undefined) {
  const taps = useRef<number[]>([])
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const ambient = useRef<HTMLCanvasElement>(null)
  const phone = useRef<HTMLImageElement>(null)
  const backdrop = useRef(203)
  const dismiss = useRef<() => void>(undefined)

  useEffect(() => () => dismiss.current?.(), [])

  function onTap(event: MouseEvent<HTMLSpanElement>) {
    const panel = dialog.current!
    if (panel.open) return
    const now = event.timeStamp
    taps.current = taps.current.filter(time => now - time <= 650)
    if (taps.current.push(now) < 3) return
    taps.current = []

    const glyph = event.currentTarget
    const film = video.current!
    const canvas = ambient.current!
    const ctx = canvas.getContext('2d', { alpha: false })
    const image = phone.current!
    const resume = pauseMedia()
    film.muted = false
    film.currentTime = 0
    const playback = film.play()

    panel.showModal()
    let flight = measure(glyph, film)
    const resize = new ResizeObserver(() => { flight = measure(glyph, film) })
    resize.observe(film)
    resize.observe(glyph)
    let raf = 0
    let lastTime = -1
    let lastSample = -1

    function draw(now: number) {
      const t = film.currentTime
      if (!film.paused && !film.ended) raf = requestAnimationFrame(draw)
      if (t === lastTime && (t < finale || lastSample >= 0)) return
      const grey = backdrop.current
      if (lastTime < handoff + crossfade || t < handoff + crossfade) {
        const reveal = ease(t / revealEnd)
        const progress = ease((t - revealEnd) / (handoff - revealEnd))
        const mix = ease((t - handoff) / crossfade)
        const [x, y, sx, sy] = flight.from.map((v, i) => v + (flight.to[i]! - v) * progress)
        image.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${sx}, ${sy})`
        glyph.style.opacity = String(1 - reveal)
        image.style.opacity = String(reveal * (1 - mix))
        film.style.opacity = String(mix)
        panel.style.backgroundColor = `rgb(${grey} ${grey} ${grey} / ${ease(t / handoff)})`
      }
      if ((t >= 1.5) !== (lastTime >= 1.5)) panel.toggleAttribute('data-ready', t >= 1.5)
      if (t >= finale && !film.seeking && film.readyState >= 2) {
        if (lastSample < 0 || now - lastSample >= 1000 / 30 - 1) {
          ctx?.drawImage(film, 0, 0, canvas.width, canvas.height)
          lastSample = now
        }
        if (!panel.hasAttribute('data-finale')) {
          panel.style.backgroundColor = '#08080a'
          panel.setAttribute('data-finale', '')
        }
      } else if (t < finale && panel.hasAttribute('data-finale')) {
        panel.removeAttribute('data-finale')
        if (t >= handoff + crossfade) panel.style.backgroundColor = `rgb(${grey} ${grey} ${grey})`
      }
      lastTime = t
    }

    function stop() {
      cancelAnimationFrame(raf)
    }

    function refresh() {
      stop()
      lastSample = -1
      draw(performance.now())
    }

    function close() {
      if (dismiss.current !== close) return
      dismiss.current = undefined
      stop()
      film.removeEventListener('pause', stop)
      film.removeEventListener('play', refresh)
      film.removeEventListener('seeked', refresh)
      resize.disconnect()
      film.pause()
      resume?.()
      const timing = { duration: 220, easing: 'ease-out' }
      glyph.animate([{ opacity: glyph.style.opacity }, { opacity: 1 }], timing)
      glyph.style.removeProperty('opacity')
      const fade = panel.animate([{ opacity: 1 }, { opacity: 0 }], timing)
      fade.onfinish = () => {
        panel.close()
        panel.removeAttribute('data-ready')
        panel.removeAttribute('data-finale')
        film.currentTime = 0
      }
    }

    dismiss.current = close
    film.addEventListener('pause', stop)
    film.addEventListener('play', refresh)
    film.addEventListener('seeked', refresh)
    refresh()
    playback.catch(reason => {
      if (reason.name !== 'AbortError') console.warn('Unable to play 1213', reason)
      close()
    })
  }

  const overlay = (
    <dialog
      ref={dialog}
      className="phone-edit"
      aria-label="1213"
      onCancel={event => { event.preventDefault(); dismiss.current?.() }}
      onKeyDown={event => {
        if (event.key === 'Escape' || event.key.startsWith('Arrow') || event.code === 'Space') {
          event.stopPropagation()
        }
      }}
    >
      <div className="edit-frame">
        <canvas ref={ambient} width="48" height="36" aria-hidden="true" />
        <video
          ref={video}
          src={media + '1213.mp4'}
          preload="none"
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          onLoadedData={event => { backdrop.current = sampleGrey(event.currentTarget) }}
          onEnded={() => dismiss.current?.()}
          onError={() => dismiss.current?.()}
        />
        <img ref={phone} src={media + '1213-phone.png'} width="588" height="912" alt="" />
      </div>
      <button type="button" aria-label="Close" onClick={() => dismiss.current?.()}>×</button>
    </dialog>
  )

  return { onTap, overlay }
}
