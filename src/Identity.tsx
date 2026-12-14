import type { MouseEventHandler, RefObject } from 'react'
import { siDiscord, siGithub } from 'simple-icons'
import { profiles } from './config'
import { usePhoneEdit } from './PhoneEdit'
import { antigravityMark, telegramPlane, type MorphTarget } from './targets'

const services = {
  Telegram: { path: telegramPlane, viewBox: '3.7 5.3 14.7 14.7', target: 'telegram' },
  GitHub: { path: siGithub.path, viewBox: '0 0 24 24', target: 'github' },
  Discord: { path: siDiscord.path, viewBox: '0 0 24 24', target: 'discord' },
} as const

// All seven layers share the original viewBox, so kerning never depends
// on rounding seven independent CSS widths.
const letters = [
  { center: 13, path: 'M0 0h26v120H0z' },
  { center: 48, path: 'M35 32h26v88H35z' },
  { center: 83, path: 'M70 0h26v120H70z' },
  { center: 156, path: 'M105 120V32h32l19 53 19-53h32v88h-24V70l-18 50h-18l-18-50v50z' },
  { center: 256.5, trigger: true, path: 'M257 32c27 0 43 18 43 45v7h-61c2 11 9 17 19 17 8 0 14-3 17-9h24c-5 18-20 28-42 28-27 0-44-18-44-44 0-25 18-44 44-44Zm-18 36h36c-1-10-8-17-18-17-9 0-16 6-18 17Z' },
  { center: 348.5, path: 'M306 32h26v34l28-34h30l-35 41 36 47h-32l-27-37v37h-26z' },
  { center: 425, path: 'M467 67h-26c-1-9-7-14-15-14-11 0-17 9-17 23s6 23 17 23c8 0 14-5 15-14h26c-2 21-18 35-41 35-26 0-43-18-43-44s17-44 43-44c23 0 39 14 41 35Z' },
]

function Wordmark({ onTap }: { onTap: MouseEventHandler<HTMLSpanElement> }) {
  return (
    <h1>
      <span className="sr-only">lilмекс</span>
      <span className="wordmark" aria-hidden="true">
        {letters.map(({ center, path, trigger }) => (
          <span
            key={center}
            className="glyph"
            style={{ transformOrigin: `${center / 467 * 100}% 50%` }}
            onClick={trigger ? onTap : undefined}
          >
            <svg viewBox="0 0 467 120" fill="currentColor">
              <path d={path} fillRule="evenodd" />
              {trigger && <rect x="213" y="32" width="87" height="88" fill="transparent" />}
            </svg>
          </span>
        ))}
        <span className="ink-dot" />
      </span>
    </h1>
  )
}

type IdentityProps = {
  builtIn: boolean
  onBuiltInToggle: () => void
  pauseForEdit: () => (() => void) | undefined
  onTargetChange: (target: MorphTarget) => void
  onOpenWork: () => void
  onPreloadWork: () => void
  workButtonRef: RefObject<HTMLButtonElement | null>
  projectCount: number
}

export function Identity({
  builtIn,
  onBuiltInToggle,
  pauseForEdit,
  onTargetChange,
  onOpenWork,
  onPreloadWork,
  workButtonRef,
  projectCount,
}: IdentityProps) {
  const { onTap, overlay } = usePhoneEdit(pauseForEdit)
  return (
    <section className="identity">
      <Wordmark onTap={onTap} />
      {overlay}
      <nav className="flex items-center justify-between" aria-label="Social profiles">
        {(Object.keys(services) as Array<keyof typeof services>).map(name => {
          const { path, viewBox, target } = services[name]
          return (
            <a
              className="social"
              key={name}
              href={profiles[name]}
              target="_blank"
              rel="noopener noreferrer"
              onPointerEnter={e => { if (e.pointerType !== 'touch') onTargetChange(target) }}
              onPointerLeave={e => { if (e.pointerType !== 'touch') onTargetChange('none') }}
              onFocus={() => onTargetChange(target)}
              onBlur={() => onTargetChange('none')}
            >
              <span className="social-ink">
                <svg className="service" fill="currentColor" viewBox={viewBox} aria-hidden="true">
                  <path d={path} />
                </svg>
                {name}
                <svg className="arrow" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" fill="none" aria-hidden="true">
                  <path d="M2 14 14 2M3 2h11v11" />
                </svg>
              </span>
            </a>
          )
        })}
      </nav>
      <div className="index-entry">
        <button
          ref={workButtonRef}
          type="button"
          className="work-trigger"
          onClick={onOpenWork}
          onPointerEnter={e => { if (e.pointerType !== 'touch') onPreloadWork() }}
          onFocus={onPreloadWork}
          aria-label={`Work — ${projectCount} projects`}
        >
          <span className="work-trigger-label">Work</span>
          <span className="work-trigger-count">{String(projectCount).padStart(2, '0')}</span>
          <svg className="work-trigger-arrow" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
            <path d="M2 8h12M9.5 3.5 14 8l-4.5 4.5" />
          </svg>
        </button>
        <button
          type="button"
          className="built-in"
          aria-expanded={builtIn}
          aria-controls="projection"
          aria-label={builtIn ? 'Close Antigravity video' : 'Built in Antigravity — play video'}
          onClick={onBuiltInToggle}
          onPointerEnter={e => { if (e.pointerType !== 'touch') onTargetChange('antigravity') }}
          onPointerLeave={e => { if (e.pointerType !== 'touch') onTargetChange('none') }}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) onTargetChange('antigravity') }}
          onBlur={() => onTargetChange('none')}
        >
          Built in
          <svg className="built-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d={antigravityMark} />
          </svg>
          <span className="built-name"><span>Antigravity</span></span>
          <svg className="built-plus" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M2 8h12M8 2v12" />
          </svg>
        </button>
      </div>
    </section>
  )
}
