import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { startField } from './field'
import { Identity } from './Identity'
import { Player } from './Player'
import type { MorphTarget } from './targets'
import './style.css'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const field = useRef<ReturnType<typeof startField>>(undefined)
  const releaseTimer = useRef(0)
  const [supported, setSupported] = useState(true)
  const [watching, setWatching] = useState(false)
  const [motion, setMotion] = useState(!reduced.matches)

  useEffect(() => {
    const sync = () => setMotion(!reduced.matches)
    reduced.addEventListener('change', sync)
    const scene = startField(canvas.current!, audio.current!, video.current!, !reduced.matches)
    field.current = scene
    setSupported(!!scene)
    return () => {
      window.clearTimeout(releaseTimer.current)
      reduced.removeEventListener('change', sync)
      scene?.dispose()
    }
  }, [])
  useEffect(() => field.current?.toggle(motion), [motion])
  useEffect(() => field.current?.project(watching), [watching])

  const setMorphTarget = useCallback((next: MorphTarget) => {
    window.clearTimeout(releaseTimer.current)
    if (next !== 'none') {
      field.current?.morph(next)
    } else {
      // Short grace delay lets pointer glides between nav links morph
      // symbol-to-symbol without dipping back to the free sculpture.
      releaseTimer.current = window.setTimeout(() => {
        field.current?.morph('none')
      }, 95)
    }
  }, [])

  const handleFilmChange = useCallback((open: boolean) => {
    if (open) {
      window.clearTimeout(releaseTimer.current)
      field.current?.morph('none')
    }
    setWatching(open)
  }, [])

  const handleFilmSwitch = useCallback(() => {
    field.current?.switchFilm()
  }, [])

  return (
    <main className="relative isolate overflow-hidden" data-film={watching}>
      <canvas className={supported ? 'field' : 'field lost'} ref={canvas} aria-hidden="true" />
      <div className="field still" aria-hidden="true" />
      <Identity onTargetChange={setMorphTarget} />
      <Player
        audio={audio}
        video={video}
        watching={watching}
        motion={motion && supported}
        onFilmChange={handleFilmChange}
        onFilmSwitch={handleFilmSwitch}
        onCoverHover={active => setMorphTarget(active ? 'cover' : 'none')}
      />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
