import { useRef, useState, type RefObject } from 'react'

const media = `${import.meta.env.BASE_URL}media/`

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

type PlayerProps = { audio: AudioRef; onFilmChange: (open: boolean) => void }

function Film({ audio, onFilmChange }: PlayerProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const resume = useRef(false)

  function watch() {
    resume.current = !audio.current!.paused
    audio.current!.pause()
    dialog.current!.showModal()
    onFilmChange(true)
    void video.current!.play().catch((e: Error) => {
      if (e.name !== 'AbortError') console.warn('Use the native controls to start the film', e)
    })
  }

  function close() {
    onFilmChange(false)
    video.current!.pause()
    if (resume.current) void audio.current!.play().catch((e: Error) => {
      if (e.name !== 'AbortError') console.warn('Unable to resume music', e)
    })
  }

  return (
    <>
      <button className="film flex items-center" onClick={watch} aria-label="Watch film 0831, 21 seconds">
        <span className="caption text-right">
          <b>Watch film</b>
          <span className="timestamp">00:21</span>
        </span>
        <span className="thumbnail relative grid place-items-center overflow-hidden">
          <img src={`${media}0831.webp`} alt="" className="absolute inset-0 h-full w-full object-cover" />
          <Play />
        </span>
      </button>
      <dialog aria-label="0831" ref={dialog} onClose={close} onClick={e => {
        if (e.target === e.currentTarget) dialog.current!.close()
      }}>
        <button className="close grid place-items-center" aria-label="Close film" onClick={() => dialog.current!.close()}>
          <svg width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M3 3l20 20M3 23 23 3" />
          </svg>
        </button>
        <video ref={video} controls playsInline preload="none" poster={`${media}0831.webp`} src={`${media}0831.mp4`}
          aria-label="0831 — scooter by the water" onEnded={() => dialog.current!.close()} />
      </dialog>
    </>
  )
}

export function Player({ audio, onFilmChange }: PlayerProps) {
  return (
    <footer className="flex items-center justify-between">
      <Soundtrack audio={audio} />
      <Film audio={audio} onFilmChange={onFilmChange} />
    </footer>
  )
}
