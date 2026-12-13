import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

const media = `${import.meta.env.BASE_URL}media/`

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
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

function Play({ paused = true }: { paused?: boolean }) {
  return <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d={paused ? 'M5 2.5 17.5 10 5 17.5Z' : 'M4 3H8V17H4ZM12 3H16V17H12Z'} />
  </svg>
}

type AudioRef = RefObject<HTMLAudioElement | null>

function Soundtrack({ audio }: { audio: AudioRef }) {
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
    <div className="soundtrack flex items-center">
      <audio ref={audio} preload="metadata" src={`${media}mine.m4a`} onPause={() => setPaused(true)}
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
}

export function Player({ audio, video, watching, motion, onFilmChange }: PlayerProps) {
  const resume = useRef(false)
  const [paused, setPaused] = useState(true)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(21.08)
  const [error, setError] = useState(false)
  const [waiting, setWaiting] = useState(false)

  const playFilm = useCallback(() => {
    setError(false)
    if (video.current!.error) video.current!.load()
    void video.current!.play().catch((reason: Error) => {
      if (reason.name !== 'AbortError') setError(true)
    })
  }, [video])

  function enter() {
    const track = audio.current!
    const film = video.current!
    resume.current = !track.paused
    track.pause()
    if (film.error) film.load()
    if (film.currentTime) film.currentTime = 0
    setTime(0)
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
    if (video.current!.paused) playFilm()
    else video.current!.pause()
  }, [video, playFilm])

  useEffect(() => {
    if (!watching) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') leave()
      if (event.code === 'Space' && event.target === document.body) {
        event.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [watching, leave, toggle])

  return (
    <>
      <video className="projection" ref={video} playsInline preload="none" disablePictureInPicture
        poster={`${media}0831.webp`} src={`${media}0831.mp4`} aria-hidden={!watching}
        aria-label="0831 — scooter by the water" onClick={toggle} onEnded={leave}
        onLoadedMetadata={e => setDuration(e.currentTarget.duration)}
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
        onSeeked={() => setWaiting(false)}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => { setWaiting(false); setPaused(false) }}
        onPause={() => { setPaused(true); setWaiting(false) }}
        onError={() => { setWaiting(false); setError(true) }} />
      <footer className="flex items-center justify-between">
        <Soundtrack audio={audio} />
        {watching && (
          <div className="transport flex items-center">
            <button className="play grid place-items-center shrink-0" onClick={toggle}
              aria-label={paused ? 'Play film' : 'Pause film'}>
              <Play paused={paused} />
            </button>
            <div className="caption">
              <b>{error ? 'Retry film' : waiting ? 'Loading' : '0831'}</b>
              <span className="timestamp">{clock(time)} / {clock(duration)}</span>
            </div>
            <div className="strip relative">
              <picture>
                <source media="(max-width: 650px)" srcSet={`${media}strip-compact.webp`} />
                <img src={`${media}strip.webp`} alt="" className="w-full h-full" />
              </picture>
              <i style={{ left: `${time / duration * 100}%` }} />
              <input className="inset-0 absolute h-full w-full cursor-ew-resize opacity-0"
                type="range" aria-label="Seek in film" min="0" max={duration} value={time}
                step="0.01" aria-valuetext={clock(time)} onChange={e => {
                  const value = e.target.valueAsNumber
                  video.current!.currentTime = value
                  setTime(value)
                }} />
            </div>
          </div>
        )}
        <button className="film flex items-center" onClick={watching ? leave : enter}
          aria-label={watching ? 'Close film' : 'Watch film 0831, 21 seconds'}>
          <span className="caption text-right">
            <b>{watching ? 'Close film' : 'Watch film'}</b>
            <span className="timestamp">{watching ? 'Esc' : '00:21'}</span>
          </span>
          {watching ? (
            <svg width="31" height="31" viewBox="0 0 32 32" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="m4 4 24 24M4 28 28 4" />
            </svg>
          ) : (
            <span className="thumbnail relative grid place-items-center overflow-hidden">
              {motion ?
                <video muted autoPlay loop playsInline disablePictureInPicture aria-hidden="true"
                  poster={`${media}0831.webp`} src={`${media}preview.mp4`} /> :
                <img src={`${media}0831.webp`} alt="" />}
              <Play />
            </span>
          )}
        </button>
      </footer>
    </>
  )
}
