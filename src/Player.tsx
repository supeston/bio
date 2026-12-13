import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { films, type Film } from './config'

const base = import.meta.env.BASE_URL
const asset = (path: string) => `${base}${path}`

function fadeIn(element: HTMLMediaElement) {
  const start = performance.now()
  if (element.muted || element.volume === 0) return
  function rise(now: number) {
    const gain = Math.min(1, Math.max(.01, (now - start) / 280))
    element.volume = gain
    if (gain < 1) requestAnimationFrame(rise)
  }
  rise(start)
}

// RMS samples from the track, in playback order.
const levels = [3,12,10,14,5,19,16,14,14,8,6,11,15,10,10,20,13,10,30,17,11,13,22,15,19,16,25,15,9,9,10,15,9,13,25,14,5,11,21,9,14,23,20,13,13,21,19,9,9,12,4,3]

function clock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

function Play({ paused = true }: { paused?: boolean }) {
  return <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d={paused ? 'M5 2.5 17.5 10 5 17.5Z' : 'M4 3H8V17H4ZM12 3H16V17H12Z'} />
  </svg>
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
      setError(false)
      track.play().catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(true)
      })
    } else track.pause()
  }
  return (
    <div
      className="soundtrack flex items-center"
      onPointerEnter={e => { if (e.pointerType !== 'touch') onHoverChange(true) }}
      onPointerLeave={e => { if (e.pointerType !== 'touch') onHoverChange(false) }}
      onFocus={() => onHoverChange(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHoverChange(false) }}
    >
      <audio ref={audio} preload="metadata" src={asset('media/mine.m4a')} onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)} onLoadedMetadata={e => setDuration(e.currentTarget.duration)}
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)} />
      <button className="play grid place-items-center shrink-0" onClick={toggle}
        aria-label={paused ? 'Play Wish You Were Mine' : 'Pause Wish You Were Mine'}>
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
        <input className="inset-0 absolute h-full w-full cursor-pointer opacity-0" type="range" aria-label="Seek in track"
          min="0" max={duration} step="0.1" value={time} aria-valuetext={clock(time)}
          onChange={e => {
            const value = e.target.valueAsNumber
            audio.current!.currentTime = value
            setTime(value)
          }} />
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
  const resume = useRef(false)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const [filmIndex, setFilmIndex] = useState(0)
  const currentFilm: Film = films[filmIndex] ?? films[0]!
  const multiple = films.length > 1
  const [paused, setPaused] = useState(true)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(currentFilm.duration)
  const [error, setError] = useState(false)
  const [waiting, setWaiting] = useState(false)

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
    setTime(0)
    setDuration(next.duration)
    setError(false)
    setWaiting(true)
    element.pause()
    element.src = asset(next.src)
    element.poster = asset(next.poster)
    element.load()
    onFilmSwitch()
    fadeIn(element)
    void element.play().catch((reason: Error) => {
      if (reason.name !== 'AbortError') setError(true)
    })
  }, [filmIndex, video, onFilmSwitch])

  const stepFilm = useCallback((delta: -1 | 1) => {
    if (films.length <= 1) return
    selectFilm(filmIndex + delta)
  }, [filmIndex, selectFilm])

  function enter() {
    const track = audio.current!
    const film = video.current!
    resume.current = !track.paused
    track.pause()
    const targetUrl = new URL(asset(currentFilm.src), window.location.href).href
    if (film.src !== targetUrl || film.error) {
      film.src = asset(currentFilm.src)
      film.poster = asset(currentFilm.poster)
      film.load()
    } else if (film.currentTime) {
      film.currentTime = 0
    }
    setTime(0)
    setDuration(currentFilm.duration)
    fadeIn(film)
    onFilmChange(true)
    playFilm()
  }

  const leave = useCallback(() => {
    video.current!.pause()
    onFilmChange(false)
    if (resume.current) {
      const track = audio.current!
      fadeIn(track)
      void track.play().catch((reason: Error) => {
        if (reason.name !== 'AbortError') console.warn('Unable to resume music', reason)
      })
      resume.current = false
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

  const handleEnded = useCallback(() => {
    if (films.length > 1) {
      selectFilm(filmIndex + 1)
    } else {
      leave()
    }
  }, [filmIndex, selectFilm, leave])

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

  const safeDuration = duration > 0 ? duration : currentFilm.duration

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
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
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
            <button className="play grid place-items-center shrink-0" onClick={toggle}
              aria-label={paused ? `Play film ${currentFilm.title}` : `Pause film ${currentFilm.title}`}>
              <Play paused={paused} />
            </button>
            <div className="caption">
              <b>{error ? 'Retry film' : waiting ? 'Loading' : currentFilm.title}</b>
              <span className="timestamp">{clock(time)} / {clock(safeDuration)}</span>
            </div>
            <div className="strip relative">
              <picture key={currentFilm.id}>
                <source media="(max-width: 650px)" srcSet={asset(currentFilm.stripCompact)} />
                <img src={asset(currentFilm.strip)} alt="" width={1152} height={96} className="w-full h-full" />
              </picture>
              <i style={{ left: `${Math.min(100, (time / safeDuration) * 100)}%` }} />
              <input className="inset-0 absolute h-full w-full cursor-ew-resize opacity-0"
                type="range" aria-label={`Seek in film ${currentFilm.title}`} min="0" max={safeDuration} value={time}
                step="0.01" aria-valuetext={clock(time)} onChange={e => {
                  const value = e.target.valueAsNumber
                  video.current!.currentTime = value
                  setTime(value)
                }} />
            </div>
            {multiple && (
              <div className="reels flex items-center" role="group" aria-label="Film reels">
                <button
                  type="button"
                  className="reel-step grid place-items-center"
                  onClick={() => stepFilm(-1)}
                  aria-label="Previous film"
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
                  aria-label="Next film"
                >
                  <Chevron dir={1} />
                </button>
              </div>
            )}
          </div>
        )}
        <button className="film flex items-center" onClick={watching ? leave : enter}
          aria-label={watching ? 'Close film' : `Watch film ${currentFilm.title}, ${Math.round(currentFilm.duration)} seconds`}>
          <span className="caption text-right">
            <b>{watching ? 'Close film' : 'Watch film'}</b>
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
