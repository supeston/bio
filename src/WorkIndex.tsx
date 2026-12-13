import { useEffect, useRef } from 'react'
import { siGithub } from 'simple-icons'
import { projects, type WorkProject } from './config'

type WorkIndexProps = {
  activeId: string | null
  onSelect: (project: WorkProject | null) => void
  onClose: () => void
}

export function WorkIndex({ activeId, onSelect, onClose }: WorkIndexProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const linkRefs = useRef<Array<HTMLAnchorElement | null>>([])
  const lastPointerType = useRef<string>('mouse')

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function handleRowKeyDown(event: React.KeyboardEvent<HTMLAnchorElement>, index: number) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + projects.length) % projects.length
    linkRefs.current[next]?.focus()
  }

  return (
    <section className="work-panel" aria-labelledby="work-heading">
      <div className="work-head flex items-baseline justify-between">
        <h2 id="work-heading" ref={headingRef} tabIndex={-1} className="work-title">
          Work <span className="timestamp">{String(projects.length).padStart(2, '0')}</span>
        </h2>
        <button
          type="button"
          className="work-close flex items-baseline"
          onClick={onClose}
          aria-label="Close work"
        >
          <span>Close</span>
          <span className="timestamp">Esc</span>
        </button>
      </div>
      <ul
        className="work-list"
        role="list"
        data-has-active={activeId !== null}
        onPointerLeave={e => {
          if (e.pointerType !== 'touch') onSelect(null)
        }}
        onBlur={e => {
          if (
            !e.currentTarget.contains(e.relatedTarget as Node | null) &&
            !matchMedia('(hover: none)').matches
          ) {
            onSelect(null)
          }
        }}
      >
        {projects.map((project, index) => {
          const isActive = activeId === project.id
          const hasSeparateRepo = Boolean(project.repo && project.repo !== project.url)
          return (
            <li
              key={project.id}
              className="work-row"
              data-active={isActive}
              onPointerEnter={e => {
                lastPointerType.current = e.pointerType
                if (e.pointerType !== 'touch') onSelect(project)
              }}
            >
              <a
                ref={el => { linkRefs.current[index] = el }}
                className="work-link"
                href={project.url}
                target="_blank"
                rel="noopener noreferrer"
                onPointerDown={e => { lastPointerType.current = e.pointerType }}
                onClick={e => {
                  const touchMode = lastPointerType.current === 'touch' || matchMedia('(hover: none)').matches
                  if (touchMode && !isActive) {
                    e.preventDefault()
                    onSelect(project)
                  }
                }}
                onFocus={() => onSelect(project)}
                onKeyDown={e => handleRowKeyDown(e, index)}
              >
                <span className="work-num">{String(index + 1).padStart(2, '0')}</span>
                <span className="work-name">{project.title}</span>
                <span className="work-cat">{project.category}</span>
                <span className="work-open-cue" aria-hidden="true">Open</span>
                <svg className="work-arrow" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" fill="none" aria-hidden="true">
                  <path d="M2 14 14 2M3 2h11v11" />
                </svg>
              </a>
              {hasSeparateRepo && (
                <a
                  className="work-repo"
                  href={project.repo}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${project.title} repository on GitHub`}
                  onFocus={() => onSelect(project)}
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d={siGithub.path} />
                  </svg>
                </a>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
