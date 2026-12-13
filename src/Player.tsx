import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { films, type Film } from './config'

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
  element.volume = Math.min(1, Math.max(0, from))
  function step(now: number) {
    const t = Math.min(1, (now - start) / durationMs)
    // Gentle ease-out perceptual curve for natural audio handoff.
    const eased = 1 - (1 - t) * (1 - t)
    element.volume = Math.min(1, Math.max(0, from + (to - from) * eased))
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
const levels = [3,12,10,14,5,19,16,14,14,8,6,11,15,10,10,20,13,10,30,17,11,13,22,15,19,16,25,15,9,9,10,15,9,13,25,14,5,11,21,9,14,23,20,13,13,21,19,9,9,12,4,3]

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
}: {
  audio: AudioRef
  onHoverChange: (active: boolean) => void
}) {
  const [paused, setPaused] = useState(true)
  const [error, setError] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(146.38)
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
        src={asset('media/mine.m4a')}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
        onLoadedMetadata={e => setDuration(e.currentTarget.duration)}
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
      />
      <button
        type="button"
        className="play grid place-items-center shrink-0"
        onClick={toggle}
        aria-label={paused ? 'Play Wish You Were Mine' : 'Pause Wish You Were Mine'}
      >
        <Play paused={paused} />
      </button>
      <div className="caption">
        <b>Wish You Were Mine</b>
        <span>{error ? 'Audio unavailable' : 'Philip George · Sped up'}</span>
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
          }}
        />
      </div>
      <span className="timestamp">{clock(time)} <span>/</span> {clock(duration)}</span>
    </div>
  )
}

type PlayerProps = {
  audio: AudioRef
  video: RefObject<HTMLVideoElement | null>
  watching: boolean
  motion: boolean
  onFilmChange: (open: boolean) => void
  onFilmSwitch: () => void
  onCoverHover: (active: boolean) => void
}

export function Player({
  audio,
  video,
  watching,
  motion,
  onFilmChange,
  onFilmSwitch,
  onCoverHover,
}: PlayerProps) {
  const resumeTrack = useRef(false)
  const savedTrackVolume = useRef(1)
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
  const [filmIndex, setFilmIndex] = useState(0)
  const currentFilm: Film = films[filmIndex] ?? films[0]!
  const multiple = films.length > 1
  const [paused, setPaused] = useState(true)
  const [duration, setDuration] = useState(currentFilm.duration)
  const [error, setError] = useState(false)
  const [waiting, setWaiting] = useState(false)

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
    if (!watching) {
      scrubbingRef.current = false
      lastClockSecRef.current = -1
      return
    }
    const strip = stripRef.current
    const updateTravel = () => {
      if (!strip) return
      stripTravelRef.current = Math.max(0, strip.clientWidth - 2)
      const el = video.current
      const cur = scrubbingRef.current ? scrubValueRef.current : (el?.currentTime ?? 0)
      const dur = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationRef.current
      paintPlayhead(cur, dur, !scrubbingRef.current)
    }
    updateTravel()
    const observer = strip ? new ResizeObserver(updateTravel) : null
    if (strip && observer) observer.observe(strip)

    let raf = 0
    const tick = () => {
      const el = video.current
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
  }, [watching, video, paintPlayhead])

  const playFilm = useCallback(() => {
    const film = video.current!
    setError(false)
    if (film.error) film.load()
    void film.play().catch((reason: Error) => {
      if (reason.name !== 'AbortError') setError(true)
    })
  }, [video])

  const selectFilm = useCallback((nextIndex: number) => {
    const wrapped = ((nextIndex % films.length) + films.length) % films.length
    if (wrapped === filmIndex) return
    const next = films[wrapped]!
    const element = video.current!
    setFilmIndex(wrapped)
    setDuration(next.duration)
    setError(false)
    setWaiting(true)
    lastClockSecRef.current = -1
    paintPlayhead(0, next.duration, true)
    cancelFade(element)
    element.pause()
    element.src = asset(next.src)
    element.poster = asset(next.poster)
    element.load()
    onFilmSwitch()
    fadeVolume(element, 0.01, 1, 280)
    void element.play().catch((reason: Error) => {
      if (reason.name !== 'AbortError') setError(true)
    })
  }, [filmIndex, video, onFilmSwitch, paintPlayhead])

  const stepFilm = useCallback((delta: -1 | 1) => {
    if (films.length <= 1) return
    selectFilm(filmIndex + delta)
  }, [filmIndex, selectFilm])

  function enter() {
    const track = audio.current!
    const film = video.current!
    const trackPlaying = !track.paused && !track.ended
    if (trackPlaying) {
      resumeTrack.current = true
      if (track.volume > 0.05) savedTrackVolume.current = track.volume
      fadeVolume(track, track.volume, 0.001, 160, () => {
        track.pause()
      })
    } else if (!resumeTrack.current) {
      cancelFade(track)
    }

    const targetUrl = new URL(asset(currentFilm.src), window.location.href).href
    if (film.src !== targetUrl || film.error) {
      film.src = asset(currentFilm.src)
      film.poster = asset(currentFilm.poster)
      film.load()
    } else if (film.currentTime) {
      film.currentTime = 0
    }
    setDuration(currentFilm.duration)
    lastClockSecRef.current = -1
    fadeVolume(film, 0.01, 1, 280)
    onFilmChange(true)
    playFilm()
  }

  const leave = useCallback(() => {
    const film = video.current!
    cancelFade(film)
    film.pause()
    onFilmChange(false)
    if (resumeTrack.current) {
      resumeTrack.current = false
      const track = audio.current!
      cancelFade(track)
      const targetVol = Math.max(0.1, savedTrackVolume.current)
      const startVol = track.paused ? 0.001 : Math.min(track.volume, targetVol)
      track.volume = startVol
      void track.play().then(() => {
        fadeVolume(track, startVol, targetVol, 720)
      }).catch((reason: Error) => {
        if (reason.name !== 'AbortError') console.warn('Unable to resume music', reason)
      })
    }
  }, [audio, video, onFilmChange])

  const toggle = useCallback(() => {
    if (swiped.current) {
      swiped.current = false
      return
    }
    if (video.current!.paused) playFilm()
    else video.current!.pause()
  }, [video, playFilm])

  // Keep the tape reel looping continuously (0831 → 0829 → 0831) while Tape
  // mode is open so the viewer is never abruptly ejected.
  const handleEnded = useCallback(() => {
    if (films.length > 1) {
      selectFilm(filmIndex + 1)
    } else {
      const film = video.current!
      film.currentTime = 0
      lastClockSecRef.current = -1
      paintPlayhead(0, durationRef.current, true)
      playFilm()
    }
  }, [filmIndex, selectFilm, video, playFilm, paintPlayhead])

  useEffect(() => {
    if (!watching) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') leave()
      else if (event.code === 'Space' && event.target === document.body) {
        event.preventDefault()
        toggle()
      } else if (multiple && event.key === 'ArrowRight' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault()
        stepFilm(1)
      } else if (multiple && event.key === 'ArrowLeft' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault()
        stepFilm(-1)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [watching, multiple, leave, toggle, stepFilm])

  useEffect(() => {
    return () => {
      if (audio.current) cancelFade(audio.current)
      if (video.current) cancelFade(video.current)
    }
  }, [audio, video])

  return (
    <>
      <video
        className="projection"
        ref={video}
        width={810}
        height={1080}
        playsInline
        preload="none"
        disablePictureInPicture
        poster={watching ? asset(currentFilm.poster) : undefined}
        aria-hidden={!watching}
        aria-label={currentFilm.description}
        onClick={toggle}
        onEnded={handleEnded}
        onPointerDown={e => {
          if (e.pointerType === 'touch' && multiple) {
            swipeStart.current = { x: e.clientX, y: e.clientY }
          }
        }}
        onPointerUp={e => {
          const start = swipeStart.current
          swipeStart.current = null
          if (!start || !multiple) return
          const dx = e.clientX - start.x
          const dy = e.clientY - start.y
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            swiped.current = true
            stepFilm(dx < 0 ? 1 : -1)
          }
        }}
        onLoadedMetadata={e => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setDuration(e.currentTarget.duration)
          }
        }}
        onSeeked={() => setWaiting(false)}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => { setWaiting(false); setPaused(false) }}
        onPause={() => { setPaused(true); setWaiting(false) }}
        onError={() => { setWaiting(false); setError(true) }}
      />
      <footer className="flex items-center justify-between">
        <Soundtrack audio={audio} onHoverChange={onCoverHover} />
        {watching && (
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
                  const el = video.current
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
          onClick={watching ? leave : enter}
          aria-label={watching ? 'Close tape' : `Tape — ${currentFilm.title}, ${Math.round(currentFilm.duration)} seconds`}
        >
          <span className="caption text-right">
            <b>{watching ? 'Close tape' : 'Tape'}</b>
            <span className="timestamp">
              {watching
                ? 'Esc'
                : multiple
                  ? <>{currentFilm.title} <span>{filmIndex + 1}/{films.length}</span></>
                  : clock(currentFilm.duration)}
            </span>
          </span>
          {watching ? (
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
