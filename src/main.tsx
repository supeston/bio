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

function preventShortcut(event: KeyboardEvent) {
  const { code, ctrlKey, metaKey, shiftKey, altKey } = event
  const key = (code.startsWith('Key') ? code.slice(3) : event.key).toLowerCase()
  const inspect = /^[ijcшос]$/.test(key)
  const source = key === 'u' || key === 'г'
  const save = key === 's' || key === 'ы'
  if (
    code === 'F12' || key === 'f12' ||
    (ctrlKey && !altKey && (shiftKey ? inspect : source || save)) ||
    (metaKey && !shiftKey && (altKey ? inspect || source : save))
  ) event.preventDefault()
}

function placeEntrance(shell: HTMLElement, dot: HTMLElement) {
  const mark = shell.querySelector('.identity')!.getBoundingClientRect()
  const field = shell.querySelector('.field')!.getBoundingClientRect()
  const viewport = shell.getBoundingClientRect()
  // Original i-dot center in the 467 × 120 wordmark. The path is local to
  // the heading, so the heading's own entrance transform never offsets it.
  const x = mark.width * 48 / 467
  const y = mark.width * 12 / 467
  const endX = field.left + field.width / 2 - mark.left
  const endY = field.top + field.height / 2 - mark.top
  const lift = mark.top - viewport.top
  const right = mark.width + (viewport.right - mark.right) / 2
  const arc = viewport.width <= viewport.height
    ? `C ${x} ${-lift} ${right} ${-lift} ${right} ${mark.width * .13} S ${right} ${endY * .7} ${endX} ${endY}`
    : `C ${x + endX * .12} ${-lift * .92} ${endX * .63} ${-lift} ${endX} ${endY}`
  dot.style.offsetPath = `path("M ${x} ${y} ${arc}")`

  const links = shell.querySelectorAll<HTMLElement>('.social')
  for (let i = 1; i < links.length; i++) {
    const gap = links[i - 1]!.getBoundingClientRect().right - links[i]!.getBoundingClientRect().left
    links[i]!.style.setProperty('--seam', `${gap}px`)
  }
}

function prepareEntrance(shell: HTMLElement, scene: ReturnType<typeof startField>) {
  const events = new AbortController()
  const { signal } = events
  let frame = 0
  function finish() {
    if (signal.aborted) return
    events.abort()
    cancelAnimationFrame(frame)
    shell.dataset.entrance = 'done'
    scene?.finishEntrance()
  }

  if (reduced.matches) {
    finish()
    return finish
  }
  shell.addEventListener('pointerdown', event => {
    // Keep the click on the pressed control if skipping moves it under the pointer.
    const control = event.target instanceof Element && event.target.closest('a, button')
    if (control && event.isTrusted) control.setPointerCapture(event.pointerId)
    finish()
  }, { signal, capture: true })
  shell.addEventListener('focusin', finish, { signal })
  shell.addEventListener('animationend', event => {
    if (event.animationName === 'work-in') finish()
  }, { signal })

  void Promise.allSettled([
    document.fonts.load('650 16px Manrope'),
    document.fonts.load('400 12px "IBM Plex Mono"'),
  ]).then(() => document.fonts.ready).then(() => {
    if (signal.aborted) return
    frame = requestAnimationFrame(() => {
      const dot = shell.querySelector<HTMLElement>('.ink-dot')!
      const observer = new ResizeObserver(() => placeEntrance(shell, dot))
      observer.observe(shell)
      observer.observe(shell.querySelector('.identity')!)
      signal.addEventListener('abort', () => observer.disconnect(), { once: true })
      placeEntrance(shell, dot)
      shell.dataset.entrance = 'running'
      const flight = dot.getAnimations()[0]
      if (!flight?.effect) return finish()
      const impact = Number(flight.effect.getComputedTiming().endTime)
      // The compositor can start CSS a frame after this rAF. Use the actual
      // document timeline origin shared by the flight and its final frame.
      dot.addEventListener('animationstart', () => {
        scene?.startEntrance(Number(flight.startTime) + impact)
      }, { once: true, signal })
    })
  })
  return finish
}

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
  const shell = useRef<HTMLElement>(null)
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
    const events = new AbortController()
    const { signal } = events
    const prevent = (event: Event) => event.preventDefault()
    for (const type of ['selectstart', 'dragstart', 'copy', 'cut', 'contextmenu']) {
      document.addEventListener(type, prevent, { signal })
    }
    document.addEventListener('keydown', preventShortcut, { signal })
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
    const finishEntrance = prepareEntrance(shell.current!, scene)
    reduced.addEventListener('change', () => {
      finishEntrance()
      setMotion(!reduced.matches)
    }, { signal })
    return () => {
      window.clearTimeout(releaseTimer.current)
      events.abort()
      finishEntrance()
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
      ref={shell}
      className="relative isolate"
      data-film={watching}
      data-work={workOpen}
      data-preview={Boolean(workOpen && activeWork)}
    >
      <div className={supported ? 'field' : 'field lost'} aria-hidden="true">
        <canvas ref={canvas} />
      </div>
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
