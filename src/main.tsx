import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { projects, type WorkProject } from './config'
import { startField, type WorkPreviewSpec } from './field'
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
    orientation: project.orientation,
    alt: `${project.title} — ${project.category} preview`,
    width: project.width,
    height: project.height,
  }
}

function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const workPrint = useRef<HTMLImageElement>(null)
  const workButton = useRef<HTMLButtonElement>(null)
  const field = useRef<ReturnType<typeof startField>>(undefined)
  const releaseTimer = useRef(0)
  const workReleaseTimer = useRef(0)
  const preloadedWork = useRef(false)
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
      video.current!,
      workPrint.current!,
      !reduced.matches,
    )
    field.current = scene
    setSupported(!!scene)
    return () => {
      window.clearTimeout(releaseTimer.current)
      window.clearTimeout(workReleaseTimer.current)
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

  const handleSelectWork = useCallback((project: WorkProject | null) => {
    window.clearTimeout(workReleaseTimer.current)
    if (project) {
      setActiveWork(project)
      if (field.current) field.current.previewWork(toPreviewSpec(project))
      else applyFallbackPreview(project)
    } else {
      workReleaseTimer.current = window.setTimeout(() => {
        setActiveWork(null)
        if (field.current) field.current.previewWork(null)
        else applyFallbackPreview(null)
      }, 90)
    }
  }, [applyFallbackPreview])

  const handleOpenWork = useCallback(() => {
    window.clearTimeout(releaseTimer.current)
    window.clearTimeout(workReleaseTimer.current)
    field.current?.morph('none')
    handlePreloadWork()
    setWorkOpen(true)
    if (matchMedia('(hover: none)').matches && projects[0]) {
      const first = projects[0]
      setActiveWork(first)
      if (field.current) field.current.previewWork(toPreviewSpec(first))
      else applyFallbackPreview(first)
    }
  }, [handlePreloadWork, applyFallbackPreview])

  const handleCloseWork = useCallback(() => {
    window.clearTimeout(workReleaseTimer.current)
    setWorkOpen(false)
    setActiveWork(null)
    if (field.current) field.current.previewWork(null)
    else applyFallbackPreview(null)
    requestAnimationFrame(() => {
      workButton.current?.focus({ preventScroll: true })
    })
  }, [applyFallbackPreview])

  const handleFilmChange = useCallback((open: boolean) => {
    if (open) {
      window.clearTimeout(releaseTimer.current)
      window.clearTimeout(workReleaseTimer.current)
      field.current?.morph('none')
      setWorkOpen(false)
      setActiveWork(null)
      if (field.current) field.current.previewWork(null)
      else applyFallbackPreview(null)
    }
    setWatching(open)
  }, [applyFallbackPreview])

  const handleFilmSwitch = useCallback(() => {
    field.current?.switchFilm()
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
