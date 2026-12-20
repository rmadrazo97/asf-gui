// Factory settings (#settings), the approved Settings mock: how the whole factory runs, read-only. Running (pause,
// today's runs and the cap, budget, restart-needed, drift) and Configuration (applied and failed commits, the pack pin,
// the control repo), each value linked to its `.factory/` file at the applied commit; then the screens set elsewhere
// and each app's settings. Facts come from /v1/config, /v1/status and /v1/operations only; what none of them sends is
// "Not reported".
import { ActivityIcon, BotIcon, ContainerIcon, HeartPulseIcon, LightbulbIcon, SlidersHorizontalIcon, type LucideIcon } from 'lucide-react'
import type { ConfigResponse } from '../../api.ts'
import type { AppCard } from '../../apps/model.ts'
import { useAppLabel } from '../../apps/label.ts'
import { colorVars } from '../../apps/view.ts'
import { appHash, SETTINGS, type View } from '../../nav.ts'
import {
  budgetOf, capOf, capShare, configAppNames, driftOf, factoryPrompt, linksOf, packOf, pauseInCode, pauseOf, problemsOf, restartOf, usd, usdSpent,
  type Links, type OpsState,
} from '../../settings.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { Applied, ConfigUnavailable, FileSrc, NoSrc, NotSent, Out, Refused, Row, SCard, SHead, Sha, Tag, TreeSrc } from './parts.tsx'
import { useOperations } from './useOperations.ts'
import './settings.css'

const globalFetch: Fetch = (input, init) => fetch(input, init)

/** What /v1/status says about pausing and today's runs; null before status has answered. */
export interface StatusFacts { paused?: unknown; pauseReason?: unknown; dailyRuns?: unknown }

/** Why a row the operations read fills shows no value. */
function opsWhy(ops: OpsState): string {
  switch (ops.state) {
    case 'loading': return 'Reading /v1/operations…'
    case 'not-served': return 'This factory does not serve the operations read (a legacy .factory tree, or an older factory). It reports this on an OFS tree.'
    case 'unreachable': return "The factory can't be reached."
    default: return '/v1/operations did not answer.'
  }
}

function OpsSrc({ ops, links }: { ops: OpsState; links: Links }) {
  return ops.state === 'ok' ? <FileSrc file="factory.yaml" links={links} />
    : <NoSrc>{ops.state === 'not-served' ? 'needs an OFS tree' : 'not read'}</NoSrc>
}

function Running({ config, status, ops, links }: { config: ConfigResponse | null; status: StatusFacts | null; ops: OpsState; links: Links }) {
  const pause = pauseOf(ops, status, config)
  const inCode = pauseInCode(ops)
  const pausedInCode = !!pause?.paused && inCode.factory
  const cap = capOf(ops, status?.dailyRuns, config)
  const share = capShare(cap)
  const budget = budgetOf(config)
  const restart = restartOf(ops)
  const drift = driftOf(ops)
  return <SCard title="Running" hint="pause, cap, budget" data-st-card="running">
    <Row label="Paused" data-st-row="paused"
      sub={pause
        ? pause.paused ? pausedInCode ? 'No new run starts while it is paused. Paused in code: resume opens a pull request.' : 'No new run starts while it is paused.'
          : 'New runs start as work is accepted.'
        : '/v1/status has not answered.'}
      src={pausedInCode ? <FileSrc file="factory.yaml" links={links} note="paused in code" />
        : <NoSrc>set with <span className="mono">factory pause</span> / <span className="mono">resume</span></NoSrc>}>
      {pause
        ? pause.paused
          ? <><Tag tone="warn">Paused</Tag>{pause.reason && <span className="st-mut"> “{pause.reason}”</span>}</>
          : <><Tag tone="ok">Running</Tag> <span className="st-mut">not paused</span></>
        : <NotSent />}
      {pause && pause.apps.length > 0 && <div className="st-sub" data-paused-apps="">Paused apps: <span className="mono">{pause.apps.join(', ')}</span>
        {inCode.apps.length > 0 && <span className="st-mut" data-apps-in-code=""> · in code: <span className="mono">{inCode.apps.join(', ')}</span>; resume opens a pull request</span>}</div>}
    </Row>
    <Row label="Daily run cap" data-st-row="cap"
      sub={cap.inCode === false && cap.cap !== null ? `Not set in code: the default, ${cap.cap}.` : cap.inCode ? 'Set in code.' : undefined}
      src={ops.state === 'ok' ? <FileSrc file="factory.yaml" links={links} note={cap.inCode === false ? 'default' : undefined} /> : <OpsSrc ops={ops} links={links} />}>
      {cap.cap === null ? <NotSent />
        : <div className="st-cap">
          <span>{cap.used === null ? <>Cap of <b>{cap.cap}</b> runs a day <span className="st-mut">· runs today not reported</span></> : <><b>{cap.used}</b> of {cap.cap} runs today</>}</span>
          {share !== null && <div className="st-bar" role="meter" aria-label="Runs today" aria-valuemin={0} aria-valuemax={cap.cap}
            aria-valuenow={Math.min(cap.used ?? 0, cap.cap)} aria-valuetext={`${cap.used ?? 0} of ${cap.cap}`}>
            <i style={{ width: `${cap.used ? Math.max(share, 2) : 0}%` }} />
          </div>}
        </div>}
    </Row>
    <Row label="Budget" data-st-row="budget"
      sub={budget === 'uncounted' ? 'The factory reports no budget, as it does on the seat route: runs are not counted in dollars.'
        : budget ? <>Route: <span className="mono">{budget.route}</span>{budget.monthCounted ? '' : '. This month is not counted yet.'}</> : undefined}
      src={ops.state === 'ok' ? <FileSrc file="factory.yaml" links={links} note="x-asf.models" />
        : ops.state === 'not-served' ? <FileSrc file="models.yaml" links={links} /> : <OpsSrc ops={ops} links={links} />}>
      {budget === 'uncounted' ? <span className="st-none">Not counted in dollars</span>
        : !budget ? <NotSent />
          : budget.monthlyBudgetUsd === null ? <span className="st-none">No budget set</span>
            : <><b>{usdSpent(budget.monthSpentUsd)}</b> <span className="st-mut">of {usd(budget.monthlyBudgetUsd)} this month</span></>}
    </Row>
    <Row label="Restart needed" data-st-row="restart"
      sub={restart ? restart.length ? 'Takes effect after the factory restarts.' : 'Every applied setting is in effect.' : opsWhy(ops)}
      src={<OpsSrc ops={ops} links={links} />}>
      {!restart ? <NotSent />
        : restart.length ? <><Tag tone="warn">Yes</Tag> <span className="mono st-mut">{restart.join(', ')}</span></>
          : <span className="st-none">No</span>}
    </Row>
    <Row label="Config drift" data-st-row="drift"
      sub={drift ? drift.length ? undefined : 'Code and what runs agree.' : opsWhy(ops)}
      src={<OpsSrc ops={ops} links={links} />}>
      {!drift ? <NotSent />
        : drift.length
          ? <><Tag tone="warn">{drift.length === 1 ? '1 check' : `${drift.length} checks`}</Tag>
            <ul className="st-list">{drift.map((d, i) => <li key={i} data-drift={d.level}>
              <span className="mono">{d.check}</span>{d.app && <> · <span className="mono">{d.app}</span></>}
              {' '}<span className="st-mut">{d.level === 'blocks' ? '(blocked the last apply)' : '(notice)'}</span>: {d.reason}
            </li>)}</ul></>
          : <span className="st-none">None</span>}
    </Row>
    {ops.state === 'ok' && ops.stale && <div className="st-foot st-mut" data-read-stale="operations">Out of date: the last /v1/operations read failed.</div>}
  </SCard>
}

function Configuration({ config, links }: { config: ConfigResponse; links: Links }) {
  const failed = typeof config.lastFailedCommit === 'string' ? config.lastFailedCommit : null
  const problems = problemsOf(config)
  const pack = packOf(config)
  const repo = links.repo
  return <SCard title="Configuration" hint="what the factory applied" data-st-card="configuration">
    <Row label="Applied commit" data-st-row="applied" src={<TreeSrc links={links} />}
      sub={links.commit ? 'Every .factory/ file link on this page points at this commit.' : 'The factory has not applied a configuration.'}>
      {links.commit ? <Sha sha={links.commit} links={links} /> : <span className="st-none">None</span>}
    </Row>
    <Row label="Last failed commit" data-st-row="failed"
      src={problems.length ? <Out className="st-src" href={problems[0].href}><span>{problems[0].file}</span></Out> : <NoSrc>no open problem</NoSrc>}
      sub={failed && !problems.length ? 'The factory reports no open problem for it.' : undefined}>
      {failed ? <Sha sha={failed} links={links} /> : <span className="st-none">None</span>}
      {problems.length > 0 && <ul className="st-list st-probs">{problems.map((p, i) => <li key={i} className="st-prob" data-problem={p.rule}>
        {p.file}{p.line !== null ? `:${p.line}` : ''} · {p.message}
      </li>)}</ul>}
    </Row>
    <Row label="Pack pin" data-st-row="pack" src={<FileSrc file="factory.lock" links={links} />}
      sub={pack?.hashed ? 'Pinned with a content hash; the factory refuses a pack that does not match it.' : undefined}>
      {pack === undefined ? <NotSent />
        : pack === null ? <span className="st-none">No pack pinned</span>
          : <span><b className="mono">{pack.ref}</b>{pack.commit && <span className="mono st-mut" title={pack.commit}> @{pack.commit.slice(0, 7)}</span>}</span>}
    </Row>
    <Row label="Control repo" data-st-row="control" src={<TreeSrc links={links} />}
      sub="Where .factory/ lives. Changes land only by a reviewed pull request.">
      {repo ? <Out href={repo}>{repo.replace('https://github.com/', '')} ↗</Out> : <NotSent />}
    </Row>
  </SCard>
}

const ICON: Partial<Record<View, LucideIcon>> = { agents: BotIcon, machines: ContainerIcon, context: LightbulbIcon, health: HeartPulseIcon, config: SlidersHorizontalIcon }

function Elsewhere() {
  return <section className="st-card" data-st-card="elsewhere">
    <div className="st-ch"><h2>Set elsewhere</h2><span className="st-mut">shown on their own screens</span></div>
    <div className="st-links">{SETTINGS.map(([id, label, what]) => {
      const Icon = ICON[id] ?? ActivityIcon
      return <a key={id} href={`#${id}`} data-setting={id}>
        <Icon aria-hidden="true" />
        <span><span className="st-lbl">{label}</span><span className="st-mut">{what}</span></span>
        <span className="st-grow" /><span aria-hidden="true">›</span>
      </a>
    })}</div>
  </section>
}

function Apps({ names, cards }: { names: string[]; cards: AppCard[] }) {
  const labelOf = useAppLabel()
  return <section className="st-card" data-st-card="apps">
    <div className="st-ch"><h2>Apps</h2><span className="st-mut">{names.length} · each app&apos;s settings</span></div>
    {names.length
      ? <div className="st-links st-apps">{names.map(id => {
        const card = cards.find(c => c.id === id)
        return <a key={id} href={appHash(id, 'settings')} data-st-app={id}>
          {card && <span className="app-square" aria-hidden="true" style={{ ...colorVars(card), width: 20, height: 20 }} />}
          <span className="mono">{labelOf(id) === id ? id : <>{labelOf(id)} <span className="st-mut">{id}</span></>}</span>
          <span className="st-grow" /><span aria-hidden="true">›</span>
        </a>
      })}</div>
      : <div className="st-empty">The factory&apos;s configuration lists no app.</div>}
  </section>
}

/** #settings: live data only, never sample data. `live`: the link is up, so the operations read may run. */
export function FactorySettings({ config, why, status, cards, live, f = globalFetch }: {
  config: ConfigResponse | null; why?: 'loading' | 'failed'; status: StatusFacts | null; cards: AppCard[]; live: boolean; f?: Fetch
}) {
  const ops = useOperations(live, f)
  const links = linksOf(config)
  const names = configAppNames(config)
  return <div className="st" data-settings="factory">
    <SHead title="Factory settings" config={config} prompt={factoryPrompt(config)}
      sub={config ? `How the whole factory runs, across ${names.length === 1 ? '1 app' : `${names.length} apps`}` : 'How the whole factory runs, across every app'} />
    {why || !config ? <ConfigUnavailable why={why ?? 'loading'} /> : <>
      <Refused config={config} links={links} />
      <Applied links={links} />
      <Running config={config} status={status} ops={ops} links={links} />
      <Configuration config={config} links={links} />
    </>}
    <div className="st-grid2">
      <Elsewhere />
      {config && !why && <Apps names={names} cards={cards} />}
    </div>
  </div>
}
