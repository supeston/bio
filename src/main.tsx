import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { films, projects, type WorkProject } from './config'
import { startField, type FilmSwitchOptions, type WorkPreviewSpec } from './field'
import { Identity } from './Identity'
import { Player } from './Player'
import type { MorphTarget } from './targets'
import { WorkIndex } from './WorkIndex'
import './style.css'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const base = import.meta.env.BASE_URL
const asset = (path: string) => `${base}${path}`

function toPreviewSpec(project: WorkProject): WorkPreviewSpec {
  return {
    url: asset(project.preview),
    signature: projects.indexOf(project) % 7,
    orientation: project.orientation,
    alt: `${project.title} — ${project.category} preview`,
    width: project.width,
    height: project.height,
  }
}

function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const projectionStage = useRef<HTMLDivElement>(null)
  const slot0Layer = useRef<HTMLDivElement>(null)
  const slot0Poster = useRef<HTMLImageElement>(null)
  const slot0Video = useRef<HTMLVideoElement>(null)
  const slot1Layer = useRef<HTMLDivElement>(null)
  const slot1Poster = useRef<HTMLImageElement>(null)
  const slot1Video = useRef<HTMLVideoElement>(null)
  const slotRefs = useMemo(
    () => [
      { layer: slot0Layer, poster: slot0Poster, video: slot0Video },
      { layer: slot1Layer, poster: slot1Poster, video: slot1Video },
    ] as const,
    [],
  )
  const workPrint = useRef<HTMLImageElement>(null)
  const workButton = useRef<HTMLButtonElement>(null)
  const field = useRef<ReturnType<typeof startField>>(undefined)
  const releaseTimer = useRef(0)
  const preloadedWork = useRef(false)
  const preloadedFilms = useRef(false)
  const [supported, setSupported] = useState(true)
  const [watching, setWatching] = useState(false)
  const [workOpen, setWorkOpen] = useState(false)
  const [activeWork, setActiveWork] = useState<WorkProject | null>(null)
  const [motion, setMotion] = useState(!reduced.matches)

  useEffect(() => {
    const sync = () => setMotion(!reduced.matches)
    reduced.addEventListener('change', sync)
    const scene = startField(
      canvas.current!,
      audio.current!,
      {
        stage: projectionStage.current!,
        slots: [
          { layer: slot0Layer.current!, poster: slot0Poster.current!, video: slot0Video.current! },
          { layer: slot1Layer.current!, poster: slot1Poster.current!, video: slot1Video.current! },
        ],
      },
      workPrint.current!,
      !reduced.matches,
    )
    field.current = scene
    setSupported(!!scene)
    return () => {
      window.clearTimeout(releaseTimer.current)
      reduced.removeEventListener('change', sync)
      scene?.dispose()
    }
  }, [])
  useEffect(() => field.current?.toggle(motion), [motion])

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

  const applyFallbackPreview = useCallback((project: WorkProject | null) => {
    const img = workPrint.current
    if (!img) return
    if (!project) {
      img.style.opacity = '0'
      return
    }
    const spec = toPreviewSpec(project)
    img.dataset.orientation = spec.orientation
    img.width = spec.width
    img.height = spec.height
    img.src = spec.url
    img.alt = spec.alt
    img.style.opacity = '1'
  }, [])

  const handlePreloadWork = useCallback(() => {
    if (preloadedWork.current) return
    preloadedWork.current = true
    field.current?.preloadWork(projects.map(p => asset(p.preview)))
  }, [])

  const handleSelectWork = useCallback((project: WorkProject) => {
    setActiveWork(project)
    if (field.current) field.current.previewWork(toPreviewSpec(project))
    else applyFallbackPreview(project)
  }, [applyFallbackPreview])

  const handleOpenWork = useCallback(() => {
    window.clearTimeout(releaseTimer.current)
    field.current?.morph('none')
    handlePreloadWork()
    setWorkOpen(true)
    handleSelectWork(projects[0]!)
  }, [handlePreloadWork, handleSelectWork])

  const handleCloseWork = useCallback(() => {
    setWorkOpen(false)
    setActiveWork(null)
    if (field.current) field.current.previewWork(null)
    else applyFallbackPreview(null)
    requestAnimationFrame(() => {
      workButton.current?.focus({ preventScroll: true })
    })
  }, [applyFallbackPreview])

  const handlePreloadFilms = useCallback(() => {
    if (preloadedFilms.current) return
    preloadedFilms.current = true
    field.current?.preloadFilms(films.map(f => asset(f.poster)))
  }, [])

  const handleFilmChange = useCallback((open: boolean, slot?: 0 | 1, posterUrl?: string) => {
    if (open) {
      window.clearTimeout(releaseTimer.current)
      field.current?.morph('none')
      setWorkOpen(false)
      setActiveWork(null)
      if (field.current) field.current.previewWork(null)
      else applyFallbackPreview(null)
    }
    setWatching(open)
    field.current?.project(open, slot, posterUrl)
  }, [applyFallbackPreview])

  const handleFilmSwitch = useCallback((options: FilmSwitchOptions) => {
    field.current?.switchFilm(options)
  }, [])

  const isFilmSliding = useCallback(() => {
    return field.current?.isSliding() ?? false
  }, [])

  return (
    <main
      className="relative isolate overflow-hidden"
      data-film={watching}
      data-work={workOpen}
      data-preview={Boolean(workOpen && activeWork)}
    >
      <canvas className={supported ? 'field' : 'field lost'} ref={canvas} aria-hidden="true" />
      <div className="field still" aria-hidden="true" />
      <img
        ref={workPrint}
        className="work-print"
        data-orientation="landscape"
        width={960}
        height={600}
        alt=""
        aria-hidden={!workOpen || !activeWork}
      />
      {workOpen ? (
        <WorkIndex
          activeId={activeWork?.id ?? null}
          onSelect={handleSelectWork}
          onClose={handleCloseWork}
        />
      ) : (
        <Identity
          onTargetChange={setMorphTarget}
          onOpenWork={handleOpenWork}
          onPreloadWork={handlePreloadWork}
          workButtonRef={workButton}
          projectCount={projects.length}
        />
      )}
      <Player
        audio={audio}
        stageRef={projectionStage}
        slotRefs={slotRefs}
        watching={watching}
        motion={motion && supported}
        onFilmChange={handleFilmChange}
        onFilmSwitch={handleFilmSwitch}
        isFilmSliding={isFilmSliding}
        onPreloadFilms={handlePreloadFilms}
        onCoverHover={active => setMorphTarget(active ? 'cover' : 'none')}
      />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
