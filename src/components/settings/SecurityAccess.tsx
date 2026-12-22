// Security & access (#app/<name>/security), the approved SA mock: who may use this factory, read from GitHub, and the
// same for every app. Six blocks: the switch, People, What each role may do, Sign-in, Chat connector and Recent
// decisions, with a banner while GitHub is not answering or for a reader who is not the control repo's admin. Facts
// come from /v1/config, the three access reads (src/securityAccess.ts), /_console.json and /v1/operations. Nothing here
// changes anything: people change on GitHub ("Manage on GitHub", for that repo's admin only), settings by pull request.
// The factory decides what each person sees (D5: anyone with read on the control repo, only the apps they hold a role
// on); the console shows what it is sent, and the counts of what it left out.
import {
  CheckIcon, CloudOffIcon, CodeIcon, ExternalLinkIcon, EyeIcon, ClockIcon, MinusIcon, ShieldIcon, UsersIcon,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { ConfigResponse } from '../../api.ts'
import type { GitHubRole } from '../../access.ts'
import type { AppCard } from '../../apps/model.ts'
import { useAppLabel } from '../../apps/label.ts'
import { colorVars } from '../../apps/view.ts'
import { EXTERNAL_REL } from '../../links.ts'
import { ago } from '../../live.ts'
import {
  CALLBACK_USE, clock, securityPrompt, SWITCH_KEY, controlOf, peopleColumns, decisionWords, doorWords, initials, myRoles, ownerName, refusalWords, ROLE_TABLE, roleTone, youCan,
  type AccessApp, type AccessChecks, type AccessDecisions, type AccessPeople, type DecisionRow, type MyRoles, type SecretStates,
} from '../../securityAccess.ts'
import { linksOf, repoText, type Links } from '../../settings.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { useNow } from '../../useNow.ts'
import { FACTORY_REPO } from '../../versions.ts'
import type { Viewer } from '../../viewer.ts'
import { Applied, ConfigUnavailable, FileSrc, NoSrc, NotSent, Refused, Row, SCard, SHead, Sha, Tag } from './parts.tsx'
import { useAccess, type Held } from './useAccess.ts'
import { useOperations } from './useOperations.ts'
import './settings.css'
import './security.css'

const globalFetch: Fetch = (input, init) => fetch(input, init)
const ROLES_SRC = `https://github.com/${FACTORY_REPO}/blob/main/core/packages/api/src/roles.ts`
const AUTHORIZATIONS = 'https://github.com/settings/apps/authorizations'
const gh = (repo: string) => `https://github.com/${repo}`
/** A People column's key: its app, or the control repo when that is no app's. */
const colKey = (a: AccessApp) => a.app ?? '(control)'
/** The switch as this screen knows it: `unknown` while /v1/config does not say and the people read did not show it. */
type Switch = 'on' | 'off' | 'unknown'

/* ---------- small parts ---------- */

function Ext({ href, children, className = 'sa-lk' }: { href: string; children: ReactNode; className?: string }) {
  return <a className={className} href={href} target="_blank" rel={EXTERNAL_REL}>{children} <ExternalLinkIcon aria-hidden="true" className="sa-ext" /></a>
}

const Pill = ({ on, children }: { on: boolean; children: ReactNode }) => <span className={`sa-pill ${on ? 'on' : 'off'}`} data-pill={on ? 'on' : 'off'}><i />{children}</span>

function Chip({ role }: { role: GitHubRole | 'owner' | null | 'unknown' }) {
  if (role === 'unknown') return <span className="sa-role unk" data-role="unknown">not known</span>
  if (!role) return <span className="sa-role none" data-role="none">no access</span>
  return <span className={`sa-role ${roleTone(role)}`} data-role={role}>{role}</span>
}

const Avatar = ({ name, login }: { name?: string | null; login: string | null }) => <span className="sa-av" aria-hidden="true">{initials(name, login)}</span>

/** An app's colour square and name; the control repo when it is not an app shows its repo's name. */
function AppName({ a, cards, control = false }: { a: { app: string | null; repo?: { owner: string; name: string } }; cards: AppCard[]; control?: boolean }) {
  const labelOf = useAppLabel()
  const card = a.app ? cards.find(c => c.id === a.app) : undefined
  return <span className="sa-an">
    {card ? <span className="app-square" aria-hidden="true" style={{ ...colorVars(card), width: 13, height: 13, borderRadius: 4 }} /> : <span className="sa-mini" aria-hidden="true" />}
    {a.app ? labelOf(a.app) : a.repo?.name ?? 'control repo'}
    {control && <em>control repo</em>}
  </span>
}

/** A read with nothing to show yet: why, in words. */
function ReadWhy({ held, what, path, remote, ctrl }: { held: Held<unknown>; what: string; path: string; remote: boolean; ctrl: string | null }) {
  const r = held.read
  const text = r.state === 'loading' ? `Reading ${path}…`
    : r.state === 'sign-in' ? remote
      ? `GitHub roles decide here, and the remote console names no person, so ${what} is not shown here. Open the console on the factory’s computer.`
      : `Sign in with GitHub to see ${what}: with GitHub roles on, the factory shows each person only the apps they hold a role on.`
      : r.state === 'refused' ? r.rule === 'role-none' || r.rule === 'role-too-low'
        ? `You hold no role on ${ctrl ?? 'the control repo'}, so the factory shows you none of this. Its admin adds people on GitHub.`
        : `The factory refused this read (${r.rule}).`
        : r.state === 'down' ? 'GitHub is not answering, so roles cannot be read and nothing is shown.'
          : r.state === 'off' ? `This factory does not serve ${path}: it needs a newer factory.`
            : `${path} did not answer.`
  return <div className="st-empty" data-read-why={r.state}>{text}</div>
}

/* ---------- the switch ---------- */

const DOOR: Record<string, string> = { cli: 'CLI', console: 'console', mcp: 'MCP', chat: 'chat' }

function SwitchCard({ sw, owner, links, ctrl, legacy, doors }: {
  sw: Switch; owner: string | null; links: Links; ctrl: string | null; legacy: boolean; doors: ConfigResponse['decisionDoors']
}) {
  const key = <span className="mono sa-key">{SWITCH_KEY}</span>
  return <SCard title="GitHub as the access list" hint="the switch" data-sa-card="switch" data-switch={sw}>
    <div className="sa-swb">
      {sw === 'unknown' ? <>
        <div className="sa-swh"><Chip role="unknown" /><b>Not known</b><span className="st-grow" /><FileSrc file="factory.yaml" links={links} /></div>
        <p>This factory’s <span className="mono">/v1/config</span> does not say whether GitHub roles decide, and it would not show who has
          access, so the switch may be on. Its {key} line in {ctrl ? <span className="mono">{ctrl}</span> : 'the control repo'} says; a newer factory shows it here.</p>
      </> : sw === 'on' ? <>
        <div className="sa-swh"><Pill on>On</Pill><b>GitHub roles decide</b><span className="st-grow" /><FileSrc file="factory.yaml" links={links} /></div>
        <p>Your role on an app’s GitHub repo says what you may do on that app. Your role on {ctrl ? <span className="mono">{ctrl}</span> : 'the control repo'}, the
          control repo, says what you may do across the factory. A change on GitHub counts at the next action.</p>
        <div className="sa-how"><ShieldIcon aria-hidden="true" /><span>{key}: <span className="mono">true</span>
          {links.commit ? <> · applied as <Sha sha={links.commit} links={links} /></> : null}. To turn it off, merge the line removed.</span></div>
      </> : <>
        <div className="sa-swh"><Pill on={false}>Off</Pill><b>Only the owner decides</b><span className="st-grow" /><FileSrc file="factory.yaml" links={links} note="not set" /></div>
        <p>{owner ? <b className="mono">@{owner}</b> : 'The owner'}, the configured owner, decides and approves merges. People’s roles on GitHub are not read, so nobody else can act here.</p>
        <div className="sa-when"><b>When it is on</b><ul>
          <li><CheckIcon aria-hidden="true" /><span>Your role on an app’s GitHub repo says what you may do on that app.</span></li>
          <li><CheckIcon aria-hidden="true" /><span>To add or remove someone, change their role on GitHub. Nothing else.</span></li>
          <li><CheckIcon aria-hidden="true" /><span>Any approval that GitHub’s rules count can merge, not only the owner’s.</span></li>
        </ul></div>
        <div className="sa-how"><ShieldIcon aria-hidden="true" /><span>Turned on by one line, {key}: <span className="mono">true</span>, merged
          in {ctrl ? <span className="mono">{ctrl}</span> : 'the control repo'}.{legacy ? <> This install runs a legacy <span className="mono">.factory</span> tree, which cannot hold the switch: it needs the OFS tree first.</> : null}</span></div>
      </>}
    </div>
    <Row label="Decision doors" data-sa-row="doors"
      src={doors?.origin === 'policy' ? <FileSrc file="policies/local.yaml" links={links} note="decisionDoors" /> : <NoSrc>{doors ? 'the default' : 'not sent'}</NoSrc>}
      sub="Where accept, adjust, cancel and answer are taken.">
      {doors ? doors.doors.length ? <span className="st-tags">{doors.doors.map(d => <Tag key={d}>{DOOR[d] ?? d}</Tag>)}</span>
        : <span className="st-none">No door: nobody can decide</span> : <NotSent />}
    </Row>
  </SCard>
}

/* ---------- people ---------- */

function PeopleCard({ on, held, cards, me, mine, isOwner, down, remote, ctrl, configOwner, links, now }: {
  now: number; isOwner: boolean; on: boolean; held: Held<AccessPeople>; cards: AppCard[]; me: string | null; mine: MyRoles | null; down: boolean; remote: boolean
  ctrl: string | null; configOwner: string | null; links: Links
}) {
  const p = held.last
  if (!on) {
    const owner = p?.owner.login ?? configOwner
    return <SCard title="People" hint="the owner only" data-sa-card="people">
      {owner ? <div className="sa-p1" data-owner={owner}><Avatar login={owner} /><div><b>{owner}</b><span className="mono">@{owner}</span></div>
        <span className="st-grow" /><span className="sa-role strong">owner</span><FileSrc file="factory.yaml" links={links} /></div>
        : <ReadWhy held={held} what="the owner" path="/v1/access/people" remote={remote} ctrl={ctrl} />}
      <div className="sa-pnote"><UsersIcon aria-hidden="true" /><span>Roles on GitHub are read once the switch is on.</span></div>
    </SCard>
  }
  if (!p) return <SCard title="People" hint="read from GitHub" data-sa-card="people"><ReadWhy held={held} what="who has access" path="/v1/access/people" remote={remote} ctrl={ctrl} /></SCard>
  // One column per repo: the control repo, when it is also an app's repo, is that app's column.
  const apps = peopleColumns(p.apps)
  const roleIn = (who: AccessPeople['people'][number], a: AccessApp): GitHubRole | null =>
    who.roles.find(r => r.app === a.app)?.role ?? (a.control ? who.roles.find(r => r.app === null)?.role : undefined) ?? null
  const unknown = (a: AccessApp) => down || a.state === 'unreadable'
  const cell = (who: AccessPeople['people'][number], a: AccessApp) => <Chip role={unknown(a) ? 'unknown' : roleIn(who, a)} />
  // The configured owner manages every repo, also while GitHub does not answer and no role is known.
  const isAdmin = (a: AccessApp) => isOwner || mine?.get(a.app) === 'admin'
  const manage = (a: AccessApp) => isAdmin(a)
    ? <Ext href={`${gh(ownerName(a.repo))}/settings/access`} className="sa-lk sa-mg">Manage on GitHub</Ext>
    : <span className="sa-mg st-mut">admin changes it</span>
  const you = (login: string) => me && login.toLowerCase() === me.toLowerCase() ? ' · you' : ''
  const readAt = clock(p.readAt)
  const hint = down ? `${readAt ? `last read ${readAt} · ` : ''}GitHub is not answering` : `read from GitHub ${ago(p.readAt, now)}`
  const personal = apps.length > 0 && apps.every(a => a.personal)
  const hid = p.hiddenApps
  return <SCard title="People" hint={hint} data-sa-card="people">
    {down && <div className="sa-pnote bad" data-down=""><CloudOffIcon aria-hidden="true" /><span>Roles are read live for every action. GitHub is not answering, so they are not known and every action is refused.</span></div>}
    {apps.length === 0 ? <div className="st-empty">The factory lists no repo you hold a role on.</div> : <>
      <div className="sa-pt" style={{ ['--sa-n' as string]: apps.length }} role="table" aria-label="People and their roles per app">
        <div className="sa-pt-h" role="row"><span role="columnheader">Person</span>{apps.map(a => <span key={colKey(a)} className="sa-pt-a" role="columnheader" data-sa-app={a.app ?? ''}>
          <AppName a={a} cards={cards} control={a.control} />{a.app !== null && <span className="mono sa-rp">{a.repo.name}</span>}{manage(a)}</span>)}</div>
        {p.people.map(who => <div key={who.id} className="sa-pt-r" role="row" data-person={who.login}>
          <span className="sa-pn" role="rowheader"><Avatar name={who.name} login={who.login} /><span><b>{who.name ?? who.login}</b><span className="mono">@{who.login}{you(who.login)}</span></span></span>
          {apps.map(a => <span key={colKey(a)} className="sa-pc" role="cell" data-app={a.app ?? ''}>{cell(who, a)}</span>)}
        </div>)}
      </div>
      <div className="sa-pss">
        {p.people.map(who => <div key={who.id} className="sa-ps" data-person-stack={who.login}>
          <div className="sa-pn"><Avatar name={who.name} login={who.login} /><span><b>{who.name ?? who.login}</b><span className="mono">@{who.login}{you(who.login)}</span></span></div>
          <div className="sa-psr">{apps.map(a => <div key={colKey(a)}><AppName a={a} cards={cards} />{cell(who, a)}</div>)}</div>
        </div>)}
        {apps.some(isAdmin) && <div className="sa-psm">{apps.filter(isAdmin).map(a => <Ext key={colKey(a)} href={`${gh(ownerName(a.repo))}/settings/access`}>
          {a.app ?? a.repo.name} on GitHub</Ext>)}</div>}
      </div>
    </>}
    <div className="sa-pnote"><UsersIcon aria-hidden="true" /><span data-sa-hidden={hid}>
      {hid ? `${hid} app${hid > 1 ? 's are' : ' is'} hidden: you have no role on ${hid > 1 ? 'them' : 'it'}. ` : ''}
      To add someone, add them to the app’s repo on GitHub.
      {personal ? <> These repos belong to a personal account, so a collaborator is always <b>write</b> and the owner <b>admin</b>; read, triage and maintain need an organisation.</> : null}
      {p.more ? ' GitHub lists more collaborators than the factory reads, so some are not shown.' : ''}
    </span></div>
  </SCard>
}

/* ---------- what each role may do ---------- */

function TableCard({ on, viewerOf, apps }: { on: boolean; viewerOf: { login: string; mine: MyRoles } | null; apps: AccessApp[] }) {
  const labelOf = useAppLabel()
  const v = on && !!viewerOf
  return <SCard title="What each role may do" hint={on ? 'each role can also do what the weaker ones can' : 'applies once the switch is on'} data-sa-card="roles">
    <div className={`sa-t${on ? '' : ' off'}`} role="table" aria-label="What each role may do">
      <div className={`sa-tr sa-th${v ? ' v' : ''}`} role="row"><span role="columnheader">Action</span><span role="columnheader">Needs</span><span role="columnheader">On</span>
        {v && <span role="columnheader">You (@{viewerOf!.login})</span>}</div>
      {ROLE_TABLE.map(r => {
        const y = v ? youCan(r, viewerOf!.mine, apps) : null
        return <div key={r.id} className={`sa-tr${v ? ' v' : ''}`} role="row" data-sa-row={r.id}>
          <span className="sa-ta" role="cell">{r.text}{r.sub && <small>{r.sub}</small>}</span>
          <span className="sa-tn" role="cell"><Chip role={r.need} /></span>
          <span className="sa-to" role="cell">{r.on === 'app' ? 'the app’s repo' : 'the control repo'}</span>
          {y && <span className={`sa-you${y.ok ? ' ok' : ''}`} role="cell" data-you={y.ok ? 'yes' : 'no'}>
            {y.ok ? <CheckIcon aria-hidden="true" /> : <MinusIcon aria-hidden="true" />}
            {!y.ok ? 'Not you' : r.on === 'factory' ? 'You can' : `On ${y.apps.map(labelOf).join(', ')}`}
          </span>}
        </div>
      })}
    </div>
    <div className="st-foot"><a className="st-src" href={ROLES_SRC} target="_blank" rel={EXTERNAL_REL}><CodeIcon aria-hidden="true" /><span>roles.ts</span><i>in the factory’s code</i></a>
      <span className="st-mut">Fixed in code, not a setting. A public repo gives no access: GitHub answers read for anyone there, and the factory counts only real collaborators.</span></div>
  </SCard>
}

/* ---------- sign-in ---------- */

function SignInCard({ held, secrets, down, remote, ctrl }: { held: Held<AccessChecks>; secrets: SecretStates; down: boolean; remote: boolean; ctrl: string | null }) {
  const c = held.last
  if (!c) return <SCard title="Sign-in" hint="one GitHub App for this factory" data-sa-card="signin"><ReadWhy held={held} what="the sign-in checks" path="/v1/access/checks" remote={remote} ctrl={ctrl} /></SCard>
  const s = c.signIn
  const r = c.reviewApp
  const appHref = (slug?: string) => slug ? `https://github.com/settings/apps/${slug}` : 'https://github.com/settings/apps'
  const flow = (f: 'on' | 'off' | 'not-known') => down || f === 'not-known' ? <Chip role="unknown" /> : <Pill on={f === 'on'}>{f === 'on' ? 'Device flow on' : 'Device flow off'}</Pill>
  return <SCard title="Sign-in" hint="one GitHub App for this factory" data-sa-card="signin">
    <Row label="Sign-in App" data-sa-row="signin-app" src={<NoSrc>{s ? 'host.yaml · identityApp' : 'host.yaml · identityApp not set'}</NoSrc>}
      sub={s ? 'Proves who you are, nothing more. Runs, pushes and merges use the factory App.' : <>Nobody signs in with GitHub. Set up with <span className="mono">factory setup signin</span>.</>}>
      {s ? <><a className="sa-lk mono" href={appHref(s.slug)} target="_blank" rel={EXTERNAL_REL}>{s.slug ?? s.clientId} ↗</a>{s.kind === 'github-app' && <> <Tag tone="ok">no permission</Tag></>}</>
        : <span className="st-none">Not set up</span>}
    </Row>
    <Row label="Console" data-sa-row="console" src={<NoSrc>web flow</NoSrc>}
      sub={secrets.signInWeb === 'on' ? 'One click. You stay signed in; the console renews your sign-in before it ends.'
        : secrets.signInWeb === 'problem' ? 'The client secret file is not safe (mode or owner), so the console ignores it and offers the device sign-in.'
          : secrets.signInWeb === 'off' ? 'No client secret file on this computer: the console offers the device sign-in, a code to copy.' : undefined}>
      {secrets.signInWeb === 'on' ? <>Web sign-in <span className="st-mut">· one button</span></>
        : secrets.signInWeb === 'problem' ? <Tag tone="warn">Secret file refused</Tag>
          : secrets.signInWeb === 'off' ? <>Device sign-in <span className="st-mut">· a code to copy</span></> : <NotSent />}
    </Row>
    <Row label="CLI" data-sa-row="cli" src={<NoSrc>factory doctor</NoSrc>}
      sub={<><span className="mono">factory login</span> copies a code and opens GitHub. Once per computer.</>}>
      {s ? flow(s.deviceFlow) : <span className="st-none">No sign-in App</span>}
    </Row>
    {s && <Row label="Callback URLs" data-sa-row="callbacks" src={<NoSrc>host.yaml · signIn.urls</NoSrc>}
      sub={<>GitHub keeps its own copy of this list. When one changes, change both: <span className="mono">factory setup signin</span> prints the line.</>}>
      <ul className="sa-urls">{s.callbacks.map(u => <li key={u.url}><span className="mono">{u.url}</span><em>{CALLBACK_USE[u.use] ?? u.use}</em></li>)}</ul>
    </Row>}
    <Row label="Client secret" data-sa-row="secret" src={<NoSrc>factory doctor</NoSrc>}
      sub={secrets.signInWeb === 'on' ? 'Checked for mode and owner, never shown here.'
        : secrets.signInWeb === 'problem' ? 'It must be 0600 and yours.' : secrets.signInWeb === 'off' ? 'Web sign-in needs it; the device sign-in does not.' : undefined}>
      {secrets.signInWeb === 'on' ? <><span className="mono">~/.config/asf/signin-client-secret</span> <Tag tone="ok">0600</Tag></>
        : secrets.signInWeb === 'problem' ? <><span className="mono">~/.config/asf/signin-client-secret</span> <Tag tone="warn">unsafe</Tag></>
          : secrets.signInWeb === 'off' ? <span className="st-none">None</span> : <NotSent />}
    </Row>
    {r && <Row label="Review App" data-sa-row="review-app" src={<NoSrc>host.yaml · reviewApp</NoSrc>}
      sub={r.deviceFlow === 'on' ? 'Device flow must be off on the review App: untick “Enable Device Flow” on its page.'
        : secrets.reviewSecret === 'ok' ? 'Sends Approve and Request changes as your own GitHub review. Its client secret is 0600 on this computer.'
          : secrets.reviewSecret === 'problem' ? 'Its client secret file is not safe (mode or owner), so reviews from the console are off.'
            : 'Its client secret file is missing on this computer, so reviews from the console are off.'}>
      <a className="sa-lk mono" href={appHref(r.slug)} target="_blank" rel={EXTERNAL_REL}>{r.slug ?? r.clientId} ↗</a>{' '}
      {r.deviceFlow === 'on' ? <Tag tone="warn">Device flow on</Tag> : secrets.reviewSecret === 'ok' ? <Tag tone="ok">ready</Tag> : <Tag tone="warn">no secret</Tag>}
    </Row>}
    <Row label="End your sign-in" data-sa-row="end" src={<NoSrc>on GitHub</NoSrc>}
      sub="Removing the App there ends your sign-in everywhere within 60 s. To remove someone else, remove their role on GitHub.">
      <Ext href={AUTHORIZATIONS}>Authorized GitHub Apps</Ext>
    </Row>
  </SCard>
}

/* ---------- the remote MCP door ---------- */

function McpCard({ held, config, links, down, admin, remote, ctrl }: {
  held: Held<AccessChecks>; config: ConfigResponse; links: Links; down: boolean; admin: boolean; remote: boolean; ctrl: string | null
}) {
  const c = held.last
  if (!c) return <SCard title="Chat connector" hint="the remote MCP door" data-sa-card="mcp"><ReadWhy held={held} what="the chat connector" path="/v1/access/checks" remote={remote} ctrl={ctrl} /></SCard>
  const m = c.mcp.public
  if (!m) {
    return <SCard title="Chat connector" hint="the remote MCP door" data-sa-card="mcp" data-mcp="off">
      <Row label="Door" data-sa-row="door" src={<NoSrc>host.yaml · mcp.public not set</NoSrc>}
        sub={<>Agents on this machine use the local MCP door, as today. Set up with <span className="mono">factory setup remote-mcp</span>.</>}>
        <Pill on={false}>Off</Pill> <span className="st-mut">no public listener</span>
      </Row>
    </SCard>
  }
  const text = config.remoteMcp?.text ?? m.text
  const write = config.remoteMcp?.write ?? m.write
  return <SCard title="Chat connector" hint="the remote MCP door, for a Claude chat" data-sa-card="mcp" data-mcp="on">
    <Row label="Door" data-sa-row="door" src={<NoSrc>host.yaml · mcp.public</NoSrc>}
      sub={down ? 'Each call checks its token with GitHub, which is not answering: calls get “unavailable”.' : 'The chat signs in with its own GitHub App. The factory holds no secret for it.'}>
      <Pill on={!down}>{down ? 'On · refusing calls' : 'On'}</Pill> <span className="mono">{m.url}</span>
    </Row>
    <Row label="App" data-sa-row="mcp-app" src={<NoSrc>host.yaml · mcp.public.clientId</NoSrc>}
      sub={<>Not the sign-in App: its tokens work only on this door. Its callbacks are claude.ai’s and claude.com’s <span className="mono">/api/mcp/auth_callback</span>.</>}>
      <span className="mono">{m.clientId}</span> <Tag tone="ok">no permission</Tag>
    </Row>
    <Row label="Who" data-sa-row="who" src={<NoSrc>the owner id</NoSrc>} sub="Every call is checked against the owner. The role table is not used here yet.">
      <b className="mono">@{config.owner.login}</b> <span className="st-mut">only</span>
    </Row>
    <Row label="Tools" data-sa-row="tools" src={<NoSrc>fixed</NoSrc>} sub="Fields only: keys, states, dates and console links. No text a run wrote.">
      <span className="st-tags">{m.tools.map(t => <Tag key={t}>{t}</Tag>)}</span>
    </Row>
    <Row label="Run text in answers" data-sa-row="text" src={<FileSrc file="policies/local.yaml" links={links} note="remoteMcp.text" />}
      sub={text ? 'The chat reads text runs wrote.' : 'Off: answers carry fields only.'}>
      <Pill on={text}>{text ? 'On' : 'Off'}</Pill>
    </Row>
    <Row label="Changes from chat" data-sa-row="write" src={<FileSrc file="policies/local.yaml" links={links} note="remoteMcp.write" />}
      sub={write ? 'The chat may request, answer, pause, resume, retry, stop and close. Accept and approve are never offered on this door.'
        : 'Off. Accept and approve are never offered on this door.'}>
      <Pill on={write}>{write ? 'On' : 'Off'}</Pill>
    </Row>
    <Row label="Stop it now" data-sa-row="stop" src={<NoSrc>on GitHub</NoSrc>} sub="Every token of the door stops working within 60 s.">
      {admin ? <Ext href={AUTHORIZATIONS}>Revoke the door’s App</Ext> : <span className="st-none">The owner revokes it on GitHub</span>}
    </Row>
  </SCard>
}

/* ---------- recent decisions ---------- */

function LogCard({ held, on, cards, remote, ctrl, repoOf, now, nameOf }: {
  now: number; nameOf: (login: string | null) => string | undefined;
  held: Held<AccessDecisions>; on: boolean; cards: AppCard[]; remote: boolean; ctrl: string | null; repoOf: (app: string | null) => string | null
}) {
  const [who, setWho] = useState<string>('all')
  const d = held.last
  if (!d) return <SCard title="Recent decisions" hint="by person · from the run log" data-sa-card="log"><ReadWhy held={held} what="recent decisions" path="/v1/access/decisions" remote={remote} ctrl={ctrl} /></SCard>
  const name = (l: string | null) => l ?? '?'
  const people = [...new Set(d.rows.map(r => name(r.login)))]
  const pick = who !== 'all' && people.includes(who) ? who : 'all'
  const shown = pick === 'all' ? d.rows : d.rows.filter(r => name(r.login) === pick)
  const row = (r: DecisionRow, i: number) => <div key={`${r.at}-${i}`} className="sa-lr" data-decision={r.verb}>
    <Avatar name={nameOf(r.login)} login={r.login} />
    <div className="sa-lm">
      <div>{r.login ? <b className="mono">@{r.login}</b> : <b>Someone no longer listed</b>}{' '}
        {r.refused && <><span className="sa-ref">refused</span>{' '}</>}<span>{decisionWords(r)}</span>
        {r.key && <> <span className="mono sa-key-i">{r.key}</span></>}</div>
      <div className="sa-lmeta">
        {r.app ? <span><AppName a={{ app: r.app }} cards={cards} /></span> : <span>whole factory</span>}
        {r.role && <span>{r.role}</span>}
        <span>{doorWords(r)}</span>
        {r.verb === 'merged-on-approval' && <span data-merged="">merged on this approval</span>}
        {r.refused && <span className="sa-refw" data-rule={r.refused.rule}>{refusalWords(r, on, repoOf)}</span>}
      </div>
    </div>
    <span className="sa-lw">{ago(r.at, now)}</span>
  </div>
  return <SCard title="Recent decisions" hint="by person · from the run log" data-sa-card="log">
    {people.length > 1 && <div className="sa-chips" role="group" aria-label="Show decisions by">
      {['all', ...people].map(l => <button key={l} type="button" className={pick === l ? 'on' : ''} aria-pressed={pick === l} onClick={() => setWho(l)} data-who={l}>
        {l === 'all' ? 'Everyone' : l === '?' ? 'Someone no longer listed' : `@${l}`}</button>)}
    </div>}
    {shown.length ? <div className="sa-log">{shown.map(row)}</div> : <div className="st-empty">No decision in the run log yet.</div>}
    <div className="sa-pnote"><ClockIcon aria-hidden="true" /><span>Sign-ins are not listed: the factory keeps no session, GitHub does.
      {d.hidden ? ` ${d.hidden} row${d.hidden > 1 ? 's are' : ' is'} hidden: on apps you have no role on.` : ''}
      {d.unnamedRefusals ? ` ${d.unnamedRefusals} refusal${d.unnamedRefusals > 1 ? 's' : ''} by people the log does not name.` : ''}</span></div>
  </SCard>
}

/* ---------- the page ---------- */

export function SecurityAccess({ config, why, cards, viewer, remote = false, live, f = globalFetch, fixedNow }: {
  /** A fixed time (tests). */
  fixedNow?: number
  app: string; config: ConfigResponse | null; why?: 'loading' | 'failed'; cards: AppCard[]; viewer: Viewer; remote?: boolean; live: boolean; f?: Fetch
}) {
  const now = useNow(fixedNow)
  // Who is looking. While whoami cannot say (`unknown`: GitHub not answering, as the reads) the last signed-in person is
  // kept, so the lists read for them stay theirs; any other state (signed out, no access, another person) drops it.
  const signedIn = viewer.kind === 'signed-in' && viewer.login ? { login: viewer.login, owner: viewer.owner } : null
  const [kept, setKept] = useState<{ login: string; owner: boolean } | null>(signedIn)
  const keep = signedIn ?? (viewer.kind === 'unknown' ? kept : null)
  if (keep?.login !== kept?.login || keep?.owner !== kept?.owner) setKept(keep)
  const me = keep?.login ?? null
  const switchKnown = config?.access?.fromGitHub
  // With GitHub roles on the reads answer for the person looking: read once that is known, and tie what was read to them.
  // Off, every reader gets the same owner-only answer, so nothing waits on the sign-in.
  const forPerson = switchKnown === true
  const reads = useAccess(live && !why && !!config && !(forPerson && viewer.kind === 'checking'), f, forPerson ? `on ${me ?? ''}` : `off ${switchKnown ?? ''}`)
  const ops = useOperations(live && !why && !!config, f)
  const links = linksOf(config)
  const ctrl = repoText(config?.controlRepo)
  const people = reads.people.last
  // An older /v1/config sends no switch: the people read says it. When that read did not answer with a list (a sign-in
  // asked for, a refusal, GitHub down), the switch is not known; it is never shown as off then.
  const peopleSettled = !['ok', 'off', 'loading'].includes(reads.people.read.state)
  const sw: Switch = switchKnown !== undefined ? (switchKnown ? 'on' : 'off')
    : people ? (people.fromGitHub ? 'on' : 'off') : peopleSettled ? 'unknown' : 'off'
  // Not known: every block words what it could not read, as with the switch on.
  const on = sw !== 'off'
  const sub = 'Who may use this factory, read from GitHub · the same for every app'
  const head = <SHead title="Security & access" sub={sub} config={config} prompt={securityPrompt(sw === 'on', ctrl)} />
  if (why || !config) return <div className="st sa" data-settings="security">{head}<ConfigUnavailable why={why ?? 'loading'} /></div>

  const down = reads.checks.last?.github === 'not-answering' || [reads.people, reads.checks, reads.decisions].some(h => h.read.state === 'down')
  // Since when: the factory's own time when it sends one, else when this screen first saw the refusals.
  const since = clock(reads.checks.last?.github === 'not-answering' ? reads.checks.last.since : undefined)
    ?? clock([reads.people, reads.checks, reads.decisions].map(h => h.downSince).filter(Boolean).sort()[0])
  const isOwner = viewer.kind === 'signed-in' ? viewer.owner : keep?.owner ?? false
  const mine = on ? myRoles(viewer.kind === 'signed-in' ? viewer.githubRoles : undefined, people, me) : null
  const control = controlOf(people)
  const ctrlRole = mine ? (control ? mine.get(control.app) : undefined) ?? mine.get(null) ?? null : null
  // The viewer banner and the "You" column: a signed-in person, with GitHub roles on, who is not the control repo's admin.
  const viewerOf = on && me && mine && !isOwner && ctrlRole !== 'admin' ? { login: me, mine } : null
  // Revoking the door's App: the owner, or the control repo's admin.
  const admin = isOwner || ctrlRole === 'admin'
  const repoOf = (a: string | null): string | null => {
    const hit = people?.apps.find(x => (a === null ? x.control : x.app === a))
    if (hit) return ownerName(hit.repo)
    if (a === null) return ctrl
    const entry = config.apps.find(x => x.name === a)
    return entry ? repoText(entry.repo) : null
  }
  return <div className="st sa" data-settings="security" data-sa-state={down ? 'down' : viewerOf ? 'viewer' : sw}>
    {head}
    {down ? <div className="sa-ban bad" role="alert" data-sa-banner="down"><CloudOffIcon aria-hidden="true" /><div>
      <b>GitHub is not answering{since ? `, since ${since}` : ''}.</b> Roles cannot be read, so every action is refused, for everyone, until it answers.
      On the factory’s machine, <span className="mono">factory pause</span> still works.</div></div>
      : viewerOf ? <div className="sa-ban" data-sa-banner="viewer"><EyeIcon aria-hidden="true" /><div>
        <b>You can read this page.</b> You are <span className="mono">@{viewerOf.login}</span>, {ctrlRole ?? 'no role'} on {ctrl ? <span className="mono">{ctrl}</span> : 'the control repo'}.
        Who has access is changed on GitHub, by each repo’s admin.</div></div> : null}
    <Refused config={config} links={links} problemsHere={false} />
    <Applied links={links} />
    <SwitchCard sw={sw} owner={config.owner?.login ?? null} links={links} ctrl={ctrl} legacy={ops.state === 'not-served'} doors={config.decisionDoors} />
    <PeopleCard on={on} held={reads.people} cards={cards} me={me} mine={mine} isOwner={isOwner} down={down} remote={remote} ctrl={ctrl} configOwner={config.owner?.login ?? null} links={links} now={now} />
    <TableCard on={on} viewerOf={viewerOf} apps={people?.apps ?? []} />
    <SignInCard held={reads.checks} secrets={reads.secrets} down={down} remote={remote} ctrl={ctrl} />
    <McpCard held={reads.checks} config={config} links={links} down={down} admin={admin} remote={remote} ctrl={ctrl} />
    <LogCard held={reads.decisions} on={on} cards={cards} remote={remote} ctrl={ctrl} repoOf={repoOf} now={now}
      nameOf={l => (l ? people?.people.find(x => x.login.toLowerCase() === l.toLowerCase())?.name : undefined)} />
  </div>
}
