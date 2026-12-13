import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { startField } from './field'
import { Identity } from './Identity'
import { Player } from './Player'
import './style.css'

function Fullscreen() {
  const [active, setActive] = useState(false)
  useEffect(() => {
    const update = () => setActive(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  if (!document.fullscreenEnabled) return null
  return (
    <button className="expand grid place-items-center" aria-label={active ? 'Exit fullscreen' : 'Enter fullscreen'}
      onClick={() => active ? document.exitFullscreen() : document.documentElement.requestFullscreen()}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
        <path d={active ? 'M2 8h6V2M16 2v6h6M2 16h6v6M16 22v-6h6' : 'M2 9V2h7m6 0h7v7m0 6v7h-7m-6 0H2v-7'} />
      </svg>
    </button>
  )
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function App() {
  const ref = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const field = useRef<ReturnType<typeof startField>>(undefined)
  const [supported, setSupported] = useState(true)
  const [watching, setWatching] = useState(false)
  const [motion, setMotion] = useState(!reduced.matches)
  useEffect(() => {
    const sync = () => setMotion(!reduced.matches)
    reduced.addEventListener('change', sync)
    return () => reduced.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    const scene = startField(ref.current!, audio.current!, !reduced.matches)
    field.current = scene
    setSupported(!!scene)
    return () => scene?.dispose()
  }, [])
  useEffect(() => field.current?.toggle(motion && !watching), [motion, watching])

  return (
    <main className="relative isolate overflow-hidden">
      <canvas className={supported ? "field" : "field lost"} ref={ref} aria-hidden="true" />
      <div className="field still" aria-hidden="true" />
      <header className="flex items-center justify-between">
        <div className="brand flex items-center">
          <img width="45" height="30" src={`${import.meta.env.BASE_URL}mark.svg`} alt="" />
          kryptix.fun
        </div>
        <div className="tools flex items-center">
          {supported && <button className="motion flex items-center" aria-pressed={motion} aria-label="Motion"
            onClick={() => setMotion(!motion)}>
            <svg viewBox="0 0 32 28" fill="none" stroke="currentColor" strokeWidth="1.45" aria-hidden="true">
              {[0, 1, 2, 3].map(i => <ellipse key={i} cx={11.5 + i * 3} cy="14" rx="5.6" ry="12" transform={`rotate(33 ${11.5+i*3} 14)`} />)}
            </svg>
            Motion {motion ? 'on' : 'off'}
          </button>}
          <Fullscreen />
        </div>
      </header>
      <Identity />
      <Player audio={audio} onFilmChange={setWatching} />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
