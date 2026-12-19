import { Link2Icon } from 'lucide-react'
import type { CSSProperties, Ref } from 'react'
import { STATE_LABEL, type AppCard as App } from '../../apps/model.ts'
import { colorVars } from '../../apps/view.ts'
import { useAppLabel } from '../../apps/label.ts'
import { ago } from '../../live.ts'
import { appHash } from '../../nav.ts'

const repoName = (repo: string | null) => repo?.split('/')[1] ?? null

/**
 * One count tile: grey when it is 0, a dash when it is not known, a `+` when it is at least that many. A floor of 0
 * is a dash too: the capped list holds none of the app's, which says nothing about the ones it left out.
 */
function Count({ n, label, tone, floor = false }: { n: number | null; label: string; tone: string; floor?: boolean }) {
  const unknownZero = floor && n === 0
  return (
    <div className={n ? tone : 'z'} data-count={label}
      title={unknownZero ? 'None in the newest merges the factory sent; older ones were not read.' : undefined}>
      <b className="num">{n === null || unknownZero ? '—' : floor ? `${n}+` : n}</b><span>{label}</span>
    </div>
  )
}

/**
 * One app on the All apps page: its colour, name, repo and state, four counts, what happens now, and the apps it
 * shares context with. The whole card is a link to the app.
 */
export function AppCard({ app, now, dim = false, onHover, ref, style }: {
  app: App; now: number
  /** Another card is hovered and this app is not linked to it. */
  dim?: boolean
  onHover?: (id: string | null) => void
  ref?: Ref<HTMLAnchorElement>
  style?: CSSProperties
}) {
  const { id, state, counts, live } = app
  const name = useAppLabel()(id)
  const repo = repoName(app.repo)
  return (
    <a ref={ref} href={appHash(id)} className="acard" data-app={id} data-state={state} data-dim={dim || undefined}
      style={{ ...colorVars(app), ...style }} aria-label={`${name}: ${STATE_LABEL[state]}`}
      onMouseEnter={() => onHover?.(id)} onMouseLeave={() => onHover?.(null)} onFocus={() => onHover?.(id)} onBlur={() => onHover?.(null)}>
      <div className="hero">
        <div className="ht"><b>{name}</b>{repo && <span title={app.repo ?? undefined}>{repo}</span>}</div>
        <span className="state" data-pill={state}><i aria-hidden="true" />{STATE_LABEL[state]}</span>
      </div>
      <div className="body">
        <div className="stats">
          <Count n={counts.forYou} label="for you" tone="nb" />
          <Count n={counts.running} label="running" tone="pb" />
          <Count n={counts.done7d} label="done 7d" tone="db" floor={app.doneFloor} />
          <Count n={counts.failed} label="failed" tone="fb" />
        </div>
        <div className="liveln" data-live={live.kind}>
          {live.kind === 'step' ? <>
            {live.live && <span className="spin" aria-hidden="true" />}
            <span className="txt" title={live.text}>{live.text}</span>
            {live.step && <span className="stepk num" data-step title={`step ${live.step.k} of ${live.step.n}`}>{`${live.step.k}/${live.step.n}`}</span>}
            {(live.percent !== null || live.step) && <span className="bar" role="progressbar" aria-label="Progress"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={live.percent ?? Math.round(live.step!.k / live.step!.n * 100)}>
              <i style={{ width: `${live.percent ?? live.step!.k / live.step!.n * 100}%` }} />
            </span>}
          </> : <span className="txt quiet" title={live.text}>{live.text}</span>}
        </div>
        <div className="foot">
          {app.related.length
            ? app.related.map(r => <span key={r} className="lk" data-related={r}><Link2Icon className="size-3" aria-hidden="true" />{r}</span>)
            : <span data-independent>Independent</span>}
          <span className="up">{app.changedAt ? ago(app.changedAt, now) : '—'}</span>
        </div>
      </div>
    </a>
  )
}
