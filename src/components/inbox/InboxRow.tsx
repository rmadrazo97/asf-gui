import { LoaderCircleIcon } from 'lucide-react'
import type { CSSProperties, MouseEvent } from 'react'
import { useAppLabel } from '../../apps/label.ts'
import { expiryShort, expiryTag, type GroupId, type InboxLine } from '../../inbox.ts'
import { EXTERNAL_REL, githubHref } from '../../links.ts'
import { ago } from '../../live.ts'
import { TakenBackText } from '../TakenBackText.tsx'
import { ClockGlyph } from './icons.tsx'
import { markOf, type Mark } from './look.ts'

/** The tinted icon square in front of a row (and of a card in Up next). */
export function RowIcon({ mark, sev }: { mark: Mark; sev?: string }) {
  const { Icon, tone, spin } = mark
  return <span className="ix-ri" data-tone={tone} data-sev={sev}><Icon size={15} className={spin ? 'bui-spin' : undefined} aria-hidden="true" /></span>
}

/** The app chip: the app's folder mark, in its colour, and its name (`display.name`, else its id). */
export function AppTag({ app, style }: { app: string; style?: CSSProperties }) {
  const labelOf = useAppLabel()
  return <span className="ix-tag" style={style} data-app><span className="ix-folder" aria-hidden="true" />{labelOf(app)}</span>
}

/**
 * One Inbox row (`<li>`): the icon square (a checkbox on hover when rows can be picked), the title and the age, the kind
 * and one sentence (the factory's, as sent), then the app, the key, "PR merged" on a failed run whose pull request
 * merged anyway, and when the wait expires. The title is the one
 * button that opens it; a click anywhere else on the row (not on a link) does too. There is no action on the row.
 */
export function InboxRow({ line, group, now, selected, onOpen, showApp, appStyle, app: scope = null, pending = false, check, refused }: {
  line: InboxLine; group: GroupId; now: number; selected: boolean; onOpen: () => void
  /** The bulk checkbox, over the icon (never for remote or signed-out viewers); `disabled` once the cap is reached. */
  check?: { checked: boolean; disabled: boolean; onToggle: () => void }
  /** The factory's message when a bulk action refused this row. */
  refused?: string | null
  /** An action on it was sent from here and the reads after it have not landed yet. */
  pending?: boolean
  /** The app chip shows on the all-apps scope only; `appStyle` gives it the app's colour. */
  showApp: boolean; appStyle?: CSSProperties
  /** The Inbox's app scope, if any: links on the row stay in it. */
  app?: string | null
}) {
  const { key, title, untitled, keyTitle, app, label, ask, sentence, back, percent, takenBackBy, need, item, history } = line
  const when = line.updatedAt ? ago(line.updatedAt, now) : line.updated
  const expiry = expiryTag(line.expiresAt, now)
  const pr = history?.prUrl ? githubHref(history.prUrl) : null
  const click = (e: MouseEvent) => { if (!(e.target as Element).closest('a, input')) onOpen() }
  // "Untitled" only when the row has no title, branch or key: then the key-less row says so softly.
  const none = untitled && !keyTitle && title === 'Untitled'
  // An agent-raised row says so once, on its chip; the sentence leads its line.
  const raised = need?.kind === 'raised'
  const short = expiry ? expiryShort(expiry.text) : ''
  return (
    // Closing the panel hands focus back to this row's title button (usePanelClose).
    <li onClick={click} data-row={key} data-row-app={app ?? undefined} data-need={need?.kind} data-done={history?.state} aria-current={selected ? 'true' : undefined}
      data-pending={pending || undefined} aria-busy={pending || undefined} data-checked={check?.checked || undefined} className="ix-row">
      <span className={check ? 'ix-lead can' : 'ix-lead'} data-lead>
        <RowIcon mark={markOf(line, group)} sev={need?.sev} />
        {check && <input type="checkbox" checked={check.checked} disabled={check.disabled && !check.checked}
          onChange={check.onToggle} aria-label={`Select ${key}`} data-select={key} />}
      </span>
      <span className="ix-m">
        <span className="ix-tt">
          <button type="button" data-title data-untitled={untitled || undefined} aria-label={none ? `Untitled ${key}` : undefined} title={none ? undefined : title}>
            <span className={none ? 'ix-t none' : 'ix-t'}>{title}</span>
          </button>
          <span className="ix-w">
            {pending && <span className="inline-flex items-center gap-1" data-row-pending><LoaderCircleIcon className="bui-spin size-3" aria-hidden="true" />Updating…</span>}
            {when && <span data-time>{when}</span>}
          </span>
        </span>
        <span className="ix-d">
          {!raised && <span className="ix-label" data-label>{label}</span>}
          {sentence && <>{raised ? '' : ' · '}<span data-sentence>{takenBackBy ? <TakenBackText text={sentence} by={takenBackBy} app={scope} /> : sentence}</span></>}
          {!sentence && item && !history && <>{raised ? '' : ' · '}<span className="text-faint" data-unavailable>No sentence from the factory</span></>}
          {percent !== null && <> · <span className="num" data-percent title="Steps finished, out of six">{`${percent}%`}</span></>}
        </span>
        {ask && <span className="ix-ask" data-ask>{ask}</span>}
        {back && <span className="ix-back" data-back>{back}</span>}
        {refused && <span role="alert" className="ix-refused" data-row-refused>{refused}</span>}
        <span className="ix-tags">
          {showApp && app && <AppTag app={app} style={appStyle} />}
          {key !== '—' && !keyTitle && <span className="ix-tag mono" data-request-key>{key}</span>}
          {raised && <span className="ix-tag bot" data-raised data-label>{label}</span>}
          {need?.prMerged && <span className="ix-tag merged" data-pr-merged title="Its pull request was merged on GitHub all the same">PR merged</span>}
          {expiry && <span className={expiry.soon ? 'ix-tag soon' : 'ix-tag warm'} data-expires={expiry.soon ? 'soon' : 'later'} title={expiry.text}>
            <ClockGlyph size={11} /><span className="sr-only">{expiry.text.slice(0, expiry.text.length - short.length)}</span>{short}</span>}
          {history?.prUrl && (pr
            ? <a href={pr} target="_blank" rel={EXTERNAL_REL} className="ix-tag" data-pr-link>Pull request ↗</a>
            : <span className="ix-tag" data-pr-text>Pull request</span>)}
        </span>
      </span>
    </li>
  )
}
