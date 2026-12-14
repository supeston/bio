import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react'
import { antigravity, films, soundtrack, type Film } from './config'
import type { FilmSwitchOptions } from './field'

const base = import.meta.env.BASE_URL
const asset = (path: string) => `${base}${path}`

const activeFades = new WeakMap<HTMLMediaElement, number>()

function cancelFade(element: HTMLMediaElement) {
  const id = activeFades.get(element)
  if (id !== undefined) {
    cancelAnimationFrame(id)
    activeFades.delete(element)
  }
}

function fadeVolume(
  element: HTMLMediaElement,
  from: number,
  to: number,
  durationMs: number,
  onDone?: () => void,
) {
  cancelFade(element)
  if (element.muted) {
    onDone?.()
    return
  }
  const start = performance.now()
  const startVol = Math.min(1, Math.max(0, from))
  const endVol = Math.min(1, Math.max(0, to))
  element.volume = startVol
  function step(now: number) {
    const t = Math.min(1, (now - start) / durationMs)
    // Gentle ease-out perceptual curve for natural audio handoff.
    const eased = 1 - (1 - t) * (1 - t)
    const next = Math.min(1, Math.max(0, startVol + (endVol - startVol) * eased))
    element.volume = next
    // On iOS Safari `volume` is read-only (stays 1), so complete fade-outs
    // immediately instead of letting both tracks overlap.
    if (t > 0.1 && endVol < startVol && Math.abs(element.volume - next) > 0.05) {
      activeFades.delete(element)
      onDone?.()
      return
    }
    if (t < 1) {
      activeFades.set(element, requestAnimationFrame(step))
    } else {
      activeFades.delete(element)
      onDone?.()
    }
  }
  activeFades.set(element, requestAnimationFrame(step))
}

// RMS samples from the track, in playback order.
const levels = soundtrack.levels

function clock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

function Play({ paused = true }: { paused?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d={paused ? 'M5 2.5 17.5 10 5 17.5Z' : 'M4 3H8V17H4ZM12 3H16V17H12Z'} />
    </svg>
  )
}

function Chevron({ dir }: { dir: -1 | 1 }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d={dir < 0 ? 'M10 3.5 5.5 8 10 12.5' : 'M6 3.5 10.5 8 6 12.5'} />
    </svg>
  )
}

type AudioRef = RefObject<HTMLAudioElement | null>

function Soundtrack({
  audio,
  onHoverChange,
  onSeek,
}: {
  audio: AudioRef
  onHoverChange: (active: boolean) => void
  onSeek: () => void
}) {
  const [paused, setPaused] = useState(true)
  const [error, setError] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState<number>(soundtrack.duration)
  function toggle() {
    const track = audio.current!
    if (track.paused) {
      cancelFade(track)
      if (track.volume < 0.05) track.volume = 1
      setError(false)
      track.play().catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(true)
      })
    } else {
      cancelFade(track)
      track.pause()
    }
  }
  return (
    <div
      className="soundtrack flex items-center"
      onPointerEnter={e => { if (e.pointerType !== 'touch') onHoverChange(true) }}
      onPointerLeave={e => { if (e.pointerType !== 'touch') onHoverChange(false) }}
      onFocus={() => onHoverChange(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHoverChange(false) }}
    >
      <audio
        ref={audio}
        preload="metadata"
        src={asset(soundtrack.src)}
        onPause={() => { setPaused(true); onHoverChange(false) }}
        onPlay={() => setPaused(false)}
        onLoadedMetadata={e => setDuration(e.currentTarget.duration)}
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
      />
      <button
        type="button"
        className="play grid place-items-center shrink-0"
        onClick={toggle}
        aria-label={`${paused ? 'Play' : 'Pause'} ${soundtrack.title} · ${soundtrack.version}`}
      >
        <Play paused={paused} />
      </button>
      <div className="caption">
        <b>{soundtrack.title}</b>
        <span>{error ? 'Audio unavailable' : soundtrack.version}</span>
      </div>
      <div className="timeline relative flex items-center justify-between">
        {levels.map((value, i) => (
          <i key={i} style={{ height: value + 'px' }} className={i / levels.length <= time / duration ? 'played' : ''} />
        ))}
        <input
          className="inset-0 absolute h-full w-full cursor-pointer opacity-0"
          type="range"
          aria-label="Seek in track"
          min="0"
          max={duration}
          step="0.1"
          value={time}
          aria-valuetext={clock(time)}
          onChange={e => {
            const value = e.target.valueAsNumber
            audio.current!.currentTime = value
            setTime(value)
            onSeek()
          }}
        />
      </div>
      <span className="timestamp">{clock(time)} <span>/</span> {clock(duration)}</span>
    </div>
  )
}

type SlotRefs = {
  readonly layer: RefObject<HTMLDivElement | null>
  readonly poster: RefObject<HTMLImageElement | null>
  readonly video: RefObject<HTMLVideoElement | null>
}

export type FilmMode = 'tape' | 'antigravity'
export type PlayerHandle = {
  toggleAntigravity: () => void
  closeAntigravity: (resumeMusic?: boolean) => void
}

type PlayerProps = {
  ref: Ref<PlayerHandle>
  audio: AudioRef
  stageRef: RefObject<HTMLDivElement | null>
  slotRefs: readonly [SlotRefs, SlotRefs]
  mode: FilmMode | null
  motion: boolean
  onFilmChange: (mode: FilmMode | null, slot?: 0 | 1, posterUrl?: string) => void
  onFilmSwitch: (options: FilmSwitchOptions) => void
  isFilmSliding: () => boolean
  onPreloadFilms: () => void
  onCoverHover: (active: boolean) => void
}

export function Player({
  ref,
  audio,
  stageRef,
  slotRefs,
  mode,
  motion,
  onFilmChange,
  onFilmSwitch,
  isFilmSliding,
  onPreloadFilms,
  onCoverHover,
}: PlayerProps) {
  const watching = mode !== null
  const tapeOpen = mode === 'tape'
  const builtIn = mode === 'antigravity'
  const resumeTrack = useRef(false)
  const savedTrackVolume = useRef(1)
  const watchingRef = useRef(watching)
  watchingRef.current = watching
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const stripRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLElement>(null)
  const rangeRef = useRef<HTMLInputElement>(null)
  const timeTextRef = useRef<HTMLTimeElement>(null)
  const stripTravelRef = useRef(0)
  const scrubbingRef = useRef(false)
  const scrubValueRef = useRef(0)
  const lastClockSecRef = useRef(-1)
  const activeSlotRef = useRef<0 | 1>(0)
  const playOnSettle = useRef(true)
  const slotFilmIdRef = useRef<[string | null, string | null]>([null, null])
  const filmIndexRef = useRef(0)
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0)
  const [filmIndex, setFilmIndex] = useState(0)
  const currentFilm: Film = films[filmIndex] ?? films[0]!
  const multiple = films.length > 1
  const canSwitch = multiple && !builtIn
  const [paused, setPaused] = useState(true)
  const [duration, setDuration] = useState(currentFilm.duration)
  const [error, setError] = useState(false)
  const [waiting, setWaiting] = useState(false)

  const getSlot = useCallback((idx: 0 | 1) => slotRefs[idx], [slotRefs])
  const getActiveVideo = useCallback(() => slotRefs[activeSlotRef.current].video.current, [slotRefs])

  const safeDuration = duration > 0 ? duration : currentFilm.duration
  const durationRef = useRef(safeDuration)
  durationRef.current = safeDuration

  const paintPlayhead = useCallback((seconds: number, total: number, syncRange: boolean) => {
    const clamped = Math.max(0, Math.min(seconds, total))
    const ratio = total > 0 ? clamped / total : 0
    const playhead = playheadRef.current
    if (playhead) {
      const travel = stripTravelRef.current
      playhead.style.transform = `translate3d(${(ratio * travel).toFixed(2)}px, 0, 0)`
    }
    if (syncRange && rangeRef.current) {
      rangeRef.current.value = clamped.toFixed(3)
    }
    const wholeSec = Math.floor(clamped)
    if (wholeSec !== lastClockSecRef.current) {
      lastClockSecRef.current = wholeSec
      const formatted = clock(clamped)
      if (timeTextRef.current) timeTextRef.current.textContent = formatted
      if (rangeRef.current) rangeRef.current.setAttribute('aria-valuetext', formatted)
    }
  }, [])

  // Measure contact strip width off the animation loop and drive playhead at
  // native display refresh (60–165 Hz) with zero per-frame React re-renders.
  useEffect(() => {
    if (!tapeOpen) {
      scrubbingRef.current = false
      lastClockSecRef.current = -1
      return
    }
    const strip = stripRef.current
    const updateTravel = () => {
      if (!strip) return
      stripTravelRef.current = Math.max(0, strip.clientWidth - 2)
      const el = getActiveVideo()
      const cur = scrubbingRef.current ? scrubValueRef.current : (el?.currentTime ?? 0)
      const dur = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationRef.current
      paintPlayhead(cur, dur, !scrubbingRef.current)
    }
    updateTravel()
    const observer = strip ? new ResizeObserver(updateTravel) : null
    if (strip && observer) observer.observe(strip)

    let raf = 0
    const tick = () => {
      const el = getActiveVideo()
      if (el) {
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationRef.current
        const cur = scrubbingRef.current ? scrubValueRef.current : el.currentTime
        paintPlayhead(cur, dur, !scrubbingRef.current)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      observer?.disconnect()
    }
  }, [tapeOpen, getActiveVideo, paintPlayhead])

  const markSlotReadyIfDecoded = useCallback((slotIdx: 0 | 1) => {
    if (slotIdx !== activeSlotRef.current) return
    const slot = getSlot(slotIdx)
    const videoEl = slot.video.current
    const layerEl = slot.layer.current
    if (!videoEl || !layerEl) return
    if (videoEl.readyState >= 2 && !videoEl.seeking && videoEl.videoWidth > 0) {
      if (!motion) layerEl.dataset.ready = 'true'
      setWaiting(false)
    }
  }, [getSlot, motion])

  const playFilm = useCallback((target?: HTMLVideoElement | null) => {
    const film = target ?? getActiveVideo()
    if (!film) return
    setError(false)
    if (film.error) film.load()
    void film.play().catch((reason: Error) => {
      if (reason.name !== 'AbortError') setError(true)
    })
  }, [getActiveVideo])

  const selectFilm = useCallback((nextIndex: number, explicitDir?: -1 | 1) => {
    const currentIdx = filmIndexRef.current
    const wrapped = ((nextIndex % films.length) + films.length) % films.length
    if (wrapped === currentIdx) return
    const direction: -1 | 1 = explicitDir ?? (wrapped > currentIdx ? 1 : -1)
    const next = films[wrapped]!
    const outSlotIdx = activeSlotRef.current
    const inSlotIdx = (1 - outSlotIdx) as 0 | 1
    const outSlot = getSlot(outSlotIdx)
    const inSlot = getSlot(inSlotIdx)
    const outVideo = outSlot.video.current!
    const inVideo = inSlot.video.current!
    const outLayer = outSlot.layer.current!
    const inLayer = inSlot.layer.current!
    const inPoster = inSlot.poster.current!

    // Freeze outgoing video on its exact current frame so DOM and uTexOut match.
    cancelFade(outVideo)
    outVideo.pause()

    const posterUrl = asset(next.poster)
    const targetUrl = new URL(asset(next.src), window.location.href).href
    const isReversal =
      isFilmSliding() &&
      slotFilmIdRef.current[inSlotIdx] === next.id &&
      !inVideo.error &&
      !inVideo.ended

    filmIndexRef.current = wrapped
    activeSlotRef.current = inSlotIdx
    setActiveSlot(inSlotIdx)
    setFilmIndex(wrapped)
    setDuration(next.duration)
    playOnSettle.current = true
    setPaused(false)
    setError(false)
    lastClockSecRef.current = -1

    outLayer.dataset.active = 'false'
    inLayer.dataset.active = 'true'

    if (isReversal) {
      setWaiting(false)
      paintPlayhead(inVideo.currentTime, next.duration, true)
    } else {
      if (inPoster.getAttribute('src') !== posterUrl) {
        inPoster.src = posterUrl
      }
      const alreadyLoaded =
        slotFilmIdRef.current[inSlotIdx] === next.id &&
        inVideo.src === targetUrl &&
        !inVideo.error &&
        inVideo.readyState >= 1

      inLayer.dataset.ready = 'false'
      setWaiting(true)
      inVideo.preload = 'auto'
      if (alreadyLoaded) {
        inVideo.currentTime = 0
      } else {
        inVideo.src = asset(next.src)
        inVideo.load()
      }
      slotFilmIdRef.current[inSlotIdx] = next.id
      paintPlayhead(0, next.duration, true)
    }

    onFilmSwitch({
      fromSlot: outSlotIdx,
      toSlot: inSlotIdx,
      direction,
      posterUrl,
      resumeExisting: isReversal,
      onSettled() {
        if (!playOnSettle.current) return
        fadeVolume(inVideo, 0.01, 1, isReversal ? 220 : 280)
        playFilm(inVideo)
      },
    })
  }, [getSlot, isFilmSliding, onFilmSwitch, paintPlayhead, playFilm])

  const stepFilm = useCallback((delta: -1 | 1) => {
    if (films.length <= 1) return
    selectFilm(filmIndexRef.current + delta, delta)
  }, [selectFilm])

  function enter(nextMode: FilmMode) {
    const standalone = nextMode === 'antigravity'
    const clip = standalone ? antigravity : currentFilm
    if (!standalone) onPreloadFilms()
    // Measure the correct aspect before project(), and retain it through fade-out.
    stageRef.current!.dataset.mode = nextMode
    const track = audio.current!
    const slotIdx = activeSlotRef.current
    const otherIdx = (1 - slotIdx) as 0 | 1
    const active = getSlot(slotIdx)
    const inactive = getSlot(otherIdx)
    const film = active.video.current!
    const inactiveVideo = inactive.video.current!
    const activeLayer = active.layer.current!
    const inactiveLayer = inactive.layer.current!
    const activePoster = active.poster.current!

    cancelFade(inactiveVideo)
    inactiveVideo.pause()
    inactiveLayer.dataset.active = 'false'
    activeLayer.dataset.active = 'true'

    watchingRef.current = true
    const trackPlaying = !track.paused && !track.ended
    if (trackPlaying) {
      resumeTrack.current = true
      if (!activeFades.has(track) && track.volume > 0.05) savedTrackVolume.current = track.volume
      if (standalone) {
        cancelFade(track)
        track.pause()
      } else {
        fadeVolume(track, track.volume, 0.001, 160, () => {
          if (watchingRef.current) track.pause()
        })
      }
    } else if (!resumeTrack.current) {
      cancelFade(track)
    }

    const posterUrl = asset(clip.poster)
    if (activePoster.getAttribute('src') !== posterUrl) {
      activePoster.src = posterUrl
    }

    const targetUrl = new URL(asset(clip.src), window.location.href).href
    if (film.src !== targetUrl || film.error) {
      activeLayer.dataset.ready = 'false'
      setWaiting(true)
      film.src = asset(clip.src)
      film.load()
    } else if (film.currentTime > 0 && !standalone) {
      activeLayer.dataset.ready = 'false'
      setWaiting(true)
      film.currentTime = 0
    } else if (!standalone && film.readyState >= 2 && film.videoWidth > 0 && !film.seeking) {
      activeLayer.dataset.ready = String(!motion)
      setWaiting(false)
    } else {
      activeLayer.dataset.ready = 'false'
      setWaiting(true)
    }
    slotFilmIdRef.current[slotIdx] = clip.id
    setDuration(clip.duration)
    lastClockSecRef.current = -1
    if (standalone) {
      // Keep sound activation on the original tap stack, before any frame callback.
      cancelFade(film)
      film.muted = false
      film.volume = 1
      film.currentTime = 0
    } else {
      fadeVolume(film, 0.01, 1, 280)
    }
    onFilmChange(nextMode, slotIdx, posterUrl)
    playFilm(film)
  }

  const leave = useCallback((resumeMusic = true) => {
    watchingRef.current = false
    for (const idx of [0, 1] as const) {
      const el = slotRefs[idx].video.current
      if (el) {
        cancelFade(el)
        el.pause()
      }
    }
    onFilmChange(null)
    if (resumeTrack.current) {
      resumeTrack.current = false
      const track = audio.current!
      cancelFade(track)
      const targetVol = Math.max(0.1, savedTrackVolume.current)
      if (!resumeMusic) {
        track.volume = targetVol
        return
      }
      const startVol = track.paused ? 0.001 : Math.min(track.volume, targetVol)
      track.volume = startVol
      void track.play().then(() => {
        if (watchingRef.current) {
          track.pause()
          return
        }
        fadeVolume(track, startVol, targetVol, 720)
      }).catch((reason: Error) => {
        if (reason.name !== 'AbortError') console.warn('Unable to resume music', reason)
      })
    }
  }, [audio, slotRefs, onFilmChange])

  useImperativeHandle(ref, () => ({
    toggleAntigravity: () => builtIn ? leave() : enter('antigravity'),
    closeAntigravity: (resumeMusic = true) => {
      if (watchingRef.current && builtIn) leave(resumeMusic)
    },
  }))

  const toggle = useCallback(() => {
    if (isFilmSliding()) {
      playOnSettle.current = !playOnSettle.current
      setPaused(!playOnSettle.current)
      return
    }
    const film = getActiveVideo()
    if (!film) return
    if (film.paused) playFilm(film)
    else film.pause()
  }, [getActiveVideo, isFilmSliding, playFilm])

  // Keep the tape reel looping continuously (0831 → 0829 → 0811 → 0831) while Tape
  // mode is open so the viewer is never abruptly ejected.
  const handleEnded = useCallback(() => {
    if (builtIn) return leave()
    if (films.length > 1) {
      selectFilm(filmIndexRef.current + 1, 1)
    } else {
      const film = getActiveVideo()
      if (!film) return
      film.currentTime = 0
      lastClockSecRef.current = -1
      paintPlayhead(0, durationRef.current, true)
      playFilm(film)
    }
  }, [builtIn, leave, selectFilm, getActiveVideo, playFilm, paintPlayhead])

  useEffect(() => {
    if (!watching) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') leave()
      else if (event.code === 'Space' && event.target === document.body) {
        event.preventDefault()
        toggle()
      } else if (canSwitch && !(event.target instanceof HTMLInputElement)) {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
          event.preventDefault()
          stepFilm(1)
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          event.preventDefault()
          stepFilm(-1)
        }
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [watching, canSwitch, leave, toggle, stepFilm])

  useEffect(() => {
    // Chromium can consume the first click after a fast swipe even though
    // both pointer events reach the control. Handle just that tap on release.
    const shell = stageRef.current?.parentElement
    if (!shell || !canSwitch) return
    const events = new AbortController()
    const options = { capture: true, signal: events.signal }
    let tap: PointerEvent | null = null
    let activated: HTMLElement | null = null
    shell.addEventListener('pointerdown', event => {
      activated = null
      tap = swiped.current && watchingRef.current && event.isPrimary && event.pointerType === 'touch'
        ? event : null
      swiped.current = false
    }, options)
    shell.addEventListener('pointerup', event => {
      const start = tap
      tap = null
      if (!start || start.pointerId !== event.pointerId || !(start.target instanceof Element)) return
      if (event.timeStamp - start.timeStamp > 500) return
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 8) return
      activated = start.target.closest<HTMLElement>('button, a, .projection-stage')
      activated?.click()
    }, options)
    shell.addEventListener('click', event => {
      if (event.detail && event.target instanceof Node && activated?.contains(event.target)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }, options)
    return () => events.abort()
  }, [stageRef, canSwitch])

  useEffect(() => {
    return () => {
      if (audio.current) cancelFade(audio.current)
      for (const idx of [0, 1] as const) {
        const el = slotRefs[idx].video.current
        if (el) cancelFade(el)
      }
    }
  }, [audio, slotRefs])

  return (
    <>
      <div
        ref={stageRef}
        id="projection"
        className="projection-stage"
        aria-hidden={!watching}
        onClick={() => { if (!swiped.current) toggle() }}
        onPointerDown={e => {
          if (e.pointerType === 'touch' && canSwitch) {
            swipeStart.current = { x: e.clientX, y: e.clientY }
          }
        }}
        onPointerCancel={() => { swipeStart.current = null }}
        onPointerUp={e => {
          const start = swipeStart.current
          swipeStart.current = null
          if (!start || !canSwitch) return
          const dx = e.clientX - start.x
          const dy = e.clientY - start.y
          const portrait = matchMedia('(max-aspect-ratio: 1/1)').matches
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
            swiped.current = true
            stepFilm(dx < 0 ? 1 : -1)
          } else if (!portrait && Math.abs(dy) > 48 && Math.abs(dy) > Math.abs(dx) * 1.35) {
            swiped.current = true
            stepFilm(dy < 0 ? 1 : -1)
          }
        }}
      >
        {([0, 1] as const).map(slotIdx => (
          <div
            key={slotIdx}
            ref={slotRefs[slotIdx].layer}
            className="projection-slot"
            data-active={slotIdx === activeSlot}
            data-ready="false"
            aria-hidden={slotIdx !== activeSlot}
          >
            <img
              ref={slotRefs[slotIdx].poster}
              className="projection-poster"
              width={720}
              height={960}
              alt=""
              decoding="async"
            />
            <video
              ref={slotRefs[slotIdx].video}
              className="projection-video"
              width={810}
              height={1080}
              playsInline
              preload="none"
              disablePictureInPicture
              aria-label={slotIdx === activeSlot ? (builtIn ? antigravity : currentFilm).description : undefined}
              onEnded={() => { if (watchingRef.current && slotIdx === activeSlotRef.current) handleEnded() }}
              onLoadedMetadata={e => {
                if (slotIdx === activeSlotRef.current && Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
                  setDuration(e.currentTarget.duration)
                }
              }}
              onLoadedData={() => markSlotReadyIfDecoded(slotIdx)}
              onSeeked={() => markSlotReadyIfDecoded(slotIdx)}
              onWaiting={() => { if (slotIdx === activeSlotRef.current) setWaiting(true) }}
              onPlaying={() => {
                if (slotIdx !== activeSlotRef.current) return
                setPaused(false)
                markSlotReadyIfDecoded(slotIdx)
              }}
              onPause={() => {
                if (slotIdx !== activeSlotRef.current) return
                setPaused(true)
                setWaiting(false)
              }}
              onError={() => {
                if (slotIdx !== activeSlotRef.current) return
                setWaiting(false)
                setError(true)
              }}
            />
          </div>
        ))}
      </div>
      <footer className="flex items-center justify-between">
        <Soundtrack
          audio={audio}
          onHoverChange={onCoverHover}
          onSeek={() => { if (watchingRef.current && builtIn) leave() }}
        />
        {tapeOpen && (
          <div className="transport flex items-center">
            <button
              type="button"
              className="play grid place-items-center shrink-0"
              onClick={toggle}
              aria-label={paused ? `Play tape ${currentFilm.title}` : `Pause tape ${currentFilm.title}`}
            >
              <Play paused={paused} />
            </button>
            <div className="caption">
              <b>{error ? 'Retry tape' : waiting ? 'Loading' : currentFilm.title}</b>
              <span className="timestamp">
                <time ref={timeTextRef}>0:00</time> <span>/</span> {clock(safeDuration)}
              </span>
            </div>
            <div className="strip relative" ref={stripRef}>
              <picture key={currentFilm.id}>
                <source media="(max-width: 650px)" srcSet={asset(currentFilm.stripCompact)} />
                <img src={asset(currentFilm.strip)} alt="" width={1152} height={96} className="w-full h-full" />
              </picture>
              <i className="playhead" ref={playheadRef} aria-hidden="true" />
              <input
                ref={rangeRef}
                className="inset-0 absolute h-full w-full cursor-ew-resize opacity-0"
                type="range"
                aria-label={`Seek in tape ${currentFilm.title}`}
                min="0"
                max={safeDuration}
                defaultValue={0}
                step="0.005"
                aria-valuetext="0:00"
                onPointerDown={() => { scrubbingRef.current = true }}
                onPointerUp={() => { scrubbingRef.current = false }}
                onPointerCancel={() => { scrubbingRef.current = false }}
                onBlur={() => { scrubbingRef.current = false }}
                onChange={e => {
                  const value = e.target.valueAsNumber
                  scrubValueRef.current = value
                  paintPlayhead(value, safeDuration, false)
                  const el = getActiveVideo()
                  if (el) el.currentTime = value
                }}
              />
            </div>
            {multiple && (
              <div className="reels flex items-center" role="group" aria-label="Tape reels">
                <button
                  type="button"
                  className="reel-step grid place-items-center"
                  onClick={() => stepFilm(-1)}
                  aria-label="Previous tape"
                >
                  <Chevron dir={-1} />
                </button>
                {films.length <= 4 ? (
                  <div className="reel-list flex items-center">
                    {films.map((item, idx) => (
                      <button
                        type="button"
                        key={item.id}
                        className={idx === filmIndex ? 'reel-tab active' : 'reel-tab'}
                        aria-pressed={idx === filmIndex}
                        onClick={() => selectFilm(idx)}
                      >
                        {item.title}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="reel-count timestamp">
                    {String(filmIndex + 1).padStart(2, '0')} <span>/</span> {String(films.length).padStart(2, '0')}
                  </span>
                )}
                <span className="reel-count-compact timestamp">
                  {filmIndex + 1}<span>/</span>{films.length}
                </span>
                <button
                  type="button"
                  className="reel-step grid place-items-center"
                  onClick={() => stepFilm(1)}
                  aria-label="Next tape"
                >
                  <Chevron dir={1} />
                </button>
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          className="film flex items-center"
          onPointerEnter={onPreloadFilms}
          onFocus={onPreloadFilms}
          onClick={() => (tapeOpen ? leave() : enter('tape'))}
          aria-label={tapeOpen ? 'Close tape' : `Tape — ${currentFilm.title}, ${Math.round(currentFilm.duration)} seconds`}
        >
          <span className="caption text-right">
            <b>{tapeOpen ? 'Close tape' : 'Tape'}</b>
            {!tapeOpen && (
              <span className="timestamp">
                {multiple
                  ? <>{currentFilm.title} <span>{filmIndex + 1}/{films.length}</span></>
                  : clock(currentFilm.duration)}
              </span>
            )}
          </span>
          {tapeOpen ? (
            <svg width="31" height="31" viewBox="0 0 32 32" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="m4 4 24 24M4 28 28 4" />
            </svg>
          ) : (
            <span className={multiple ? 'thumbnail-wrap stacked relative' : 'thumbnail-wrap relative'}>
              <span className="thumbnail relative grid place-items-center overflow-hidden">
                {motion ? (
                  <video
                    key={currentFilm.id}
                    width={256}
                    height={156}
                    muted
                    autoPlay
                    loop
                    playsInline
                    disablePictureInPicture
                    aria-hidden="true"
                    poster={asset(currentFilm.poster)}
                    src={asset(currentFilm.preview)}
                  />
                ) : (
                  <img width={256} height={156} src={asset(currentFilm.poster)} alt="" />
                )}
                <Play />
              </span>
            </span>
          )}
        </button>
      </footer>
    </>
  )
}
