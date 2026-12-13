import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { startField } from './field'
import { Identity } from './Identity'
import { Player } from './Player'
import './style.css'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const field = useRef<ReturnType<typeof startField>>(undefined)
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
      reduced.removeEventListener('change', sync)
      scene?.dispose()
    }
  }, [])
  useEffect(() => field.current?.toggle(motion), [motion])
  useEffect(() => field.current?.project(watching), [watching])

  return (
    <main className="relative isolate overflow-hidden" data-film={watching}>
      <canvas className={supported ? 'field' : 'field lost'} ref={canvas} aria-hidden="true" />
      <div className="field still" aria-hidden="true" />
      <header className="flex items-center">
        <div className="brand flex items-center">
          <img width="45" height="30" src={`${import.meta.env.BASE_URL}mark.svg`} alt="" />
          kryptix.fun
        </div>
      </header>
      <Identity />
      <Player audio={audio} video={video} watching={watching} motion={motion && supported} onFilmChange={setWatching} />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
