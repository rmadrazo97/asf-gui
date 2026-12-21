// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SKILLS_ANSWER } from '../../fixtures/v1-skills.ts'
import { toCatalogue } from '../../skills.ts'
import type { SkillRow } from '../../skillsApi.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { AppSkills, SkillsView } from './SkillsScreen.tsx'

afterEach(cleanup)

const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status })
const answering = (body: unknown, status = 200): { f: Fetch; calls: { path: string; body: unknown }[] } => {
  const calls: { path: string; body: unknown }[] = []
  const f: Fetch = async (path, init) => { calls.push({ path, body: JSON.parse(String(init?.body)) }); return json(status, body) }
  return { f, calls }
}
const view = (answer: unknown = SKILLS_ANSWER) => render(<SkillsView app="shop" cat={toCatalogue(answer)} />).container
const click = (c: HTMLElement, sel: string) => { const el = c.querySelector<HTMLElement>(sel); if (!el) throw new Error(`no ${sel}`); fireEvent.click(el) }
const texts = (c: ParentNode, sel: string) => [...c.querySelectorAll(sel)].map(e => e.textContent)

describe('Skills & tools screen', () => {
  it('reads POST /v1/skills {app} and shows the switch, the read-only pill and the footer', async () => {
    const { f, calls } = answering(SKILLS_ANSWER)
    const { container: c } = render(<AppSkills app="shop" live f={f} />)
    expect(c.querySelector('[data-loading="skills"]')).toBeTruthy()
    await waitFor(() => expect(c.querySelector('[data-sk-tree]')).toBeTruthy())
    expect(calls).toEqual([{ path: '/v1/skills', body: { app: 'shop' } }])
    expect(c.querySelector('h1')?.textContent).toBe('shop · Skills & tools')
    expect(texts(c, '.sk-top [data-filter]')).toEqual([`Skills${SKILLS_ANSWER.skills.length}`, `Tools${SKILLS_ANSWER.tools.length}`])
    const pill = c.querySelector('[data-read-only]')!
    expect(pill.textContent).toBe("Read-only here. Edit them in the factory's code.")
    expect(pill.getAttribute('title')).toBe("The console only shows skills and tools. Change them with a pull request to the factory's code.")
    expect(c.querySelector('[data-sk-foot]')?.textContent).toBe('Add or change a skill with a pull request to .factory/skills/')
    expect(c.querySelector('[data-sk-count]')?.textContent).toBe('13 skills')
    // Nothing on the screen changes anything: no form, no input but the search.
    expect(c.querySelectorAll('form, textarea')).toHaveLength(0)
    expect([...c.querySelectorAll('input')].map(i => i.type)).toEqual(['search'])
  })

  it('tabs come from the data, with counts', () => {
    const c = view()
    expect(texts(c, '.cx-bar [data-filter]')).toEqual(['All13', 'This factory5', 'Core pack6', 'Visual pack2'])
    click(c, '[data-filter="pack:visual"]')
    expect(texts(c, '[data-sk-skill] .cx-nm')).toEqual(['diagram-style', 'explain'])
    expect(c.querySelector('[data-sk-count]')?.textContent).toBe('2 skills')
  })

  it('opens a skill: path, source, pin, size, Open in GitHub, the lead, used-by chips and the body', () => {
    const c = view()
    click(c, '[data-sk-skill="checks"]')
    const v = c.querySelector('[data-sk-view]')!
    const s = SKILLS_ANSWER.skills.find(x => x.id === 'checks')!
    expect(v.querySelector('.cx-crumb')?.textContent).toBe(s.path)
    expect(v.querySelector('[data-sk-meta]')?.textContent).toBe(`core pack·pinned @${SKILLS_ANSWER.pin[0]!.ref.slice(0, 7)}·${(s.bytes! / 1024).toFixed(1)} KB·Open in GitHub`)
    const a = v.querySelector<HTMLAnchorElement>('[data-sk-github]')!
    expect([a.href, a.target, a.rel]).toEqual([s.url, '_blank', 'noopener noreferrer'])
    expect(v.querySelector('.sk-lead')?.textContent).toBe(s.description)
    expect(v.querySelector('.sk-h')?.textContent).toBe('Used by')
    expect(texts(v, '[data-chip]')).toEqual(['stagebuild', 'stagefix', 'appshop', 'appdocs-site'])
    expect(v.querySelector('[data-ctx-body] h2')?.textContent).toBe('Checks')
    expect(c.querySelector('[data-sk-body], .cx-body')?.getAttribute('data-file')).toBe('open')
    click(c, '[data-sk-back]')
    expect(c.querySelector('[data-sk-view]')).toBeNull()
  })

  it('a local skill no app lists says it is not loaded; an unused pack skill says it is not attached; a kit says whose', () => {
    const c = view()
    click(c, '[data-sk-skill="conventions"]')
    expect(texts(c, '[data-sk-status]')).toEqual(['Not loaded: no app lists it'])
    expect(c.querySelector('[data-sk-used-by]')).toBeNull()
    expect(c.querySelector('[data-sk-meta]')?.textContent).toContain(`Control repo·@${SKILLS_ANSWER.control.ref.slice(0, 7)}`)
    click(c, '[data-sk-skill="verify"]')
    expect(texts(c, '[data-sk-status]')).toEqual(['Available, not attached'])
    click(c, '[data-sk-skill="kit-triage"]')
    expect(c.querySelector('.sk-h')?.textContent).toBe('Part of a worker’s kit')
    click(c, '[data-sk-skill="odd-notes"]')
    expect(texts(c, '[data-sk-status]')).toEqual(['Not loaded: no app lists it', 'Problem: hidden text found: the body is not shown'])
    expect(c.querySelector('[data-ctx-body]')).toBeNull()
    click(c, '[data-sk-skill="big-handbook"]')
    expect(c.querySelector('[data-sk-truncated]')?.textContent).toBe('Not all of the text is shown: open it in GitHub for the rest.')
  })

  it('a size the factory does not know is left out (not 0.0 KB); a pack with no pin says not pinned', () => {
    const c = view()
    click(c, '[data-sk-skill="diagram-style"]')
    expect(c.querySelector('[data-sk-meta]')?.textContent).toBe(`visual pack·pinned @${SKILLS_ANSWER.pin[1]!.ref.slice(0, 7)}·Open in GitHub`)
    cleanup()
    const d = view({ ...SKILLS_ANSWER, pin: [{ pack: 'core', ref: SKILLS_ANSWER.pin[0]!.ref }] })
    click(d, '[data-sk-skill="explain"]')
    expect(d.querySelector('[data-sk-meta]')?.textContent).toMatch(/^visual pack·not pinned·[\d.]+ KB·Open in GitHub$/)
    expect(d.querySelector('[data-sk-dir="/Packs/visual"]')?.textContent).toContain('not pinned')
  })

  it('a cut skills list says only the first N are listed; a whole one says nothing', () => {
    expect(view().querySelector('[data-skills-truncated]')).toBeNull()
    cleanup()
    const c = view({ ...SKILLS_ANSWER, skillsTruncated: true })
    expect(c.querySelector('[data-skills-truncated]')?.textContent).toBe(`Only the first ${SKILLS_ANSWER.skills.length} skills are listed.`)
    // The note counts what the factory sent, not what a search shows.
    fireEvent.change(c.querySelector('[data-sk-search]')!, { target: { value: 'diagram' } })
    expect(c.querySelector('[data-skills-truncated]')?.textContent).toBe(`Only the first ${SKILLS_ANSWER.skills.length} skills are listed.`)
  })

  it('a tool the factory sends no allowed for has no label; a skill cut to nothing by the total cap says so', () => {
    const cut: SkillRow = { ...SKILLS_ANSWER.skills[0]!, id: 'cut', path: '.factory/skills/cut/SKILL.md', url: null, body: '', truncated: true }
    const c = view({ ...SKILLS_ANSWER, skills: [cut], tools: [{ name: 'quiet', group: 'mcp', description: 'x', workers: [], path: null, allowed: null }] })
    click(c, '[data-sk-skill="cut"]')
    expect(c.querySelector('[data-ctx-body]')).toBeNull()
    expect(c.querySelector('[data-sk-truncated]')?.textContent).toBe('Not all of the text is shown.')
    click(c, '.sk-top [data-filter="tools"]')
    expect(c.querySelector('[data-tool="quiet"] [data-allowed]')).toBeNull()
  })

  it('markdown with HTML is shown as text, and a link that is not GitHub is not a link', () => {
    const evil: SkillRow = {
      ...SKILLS_ANSWER.skills[0]!, id: 'evil', path: '.factory/skills/evil/SKILL.md', url: 'https://github.com.evil.example/x',
      body: '# <img src=x onerror=alert(1)>\n\n<script>alert(1)</script> and [a link](javascript:alert(1))',
    }
    const c = view({ ...SKILLS_ANSWER, skills: [evil] })
    click(c, '[data-sk-skill="evil"]')
    const body = c.querySelector('[data-ctx-body]')!
    expect(body.querySelector('img, script, a')).toBeNull()
    expect(body.textContent).toContain('<script>alert(1)</script>')
    expect(c.querySelector('[data-sk-github]')).toBeNull()
  })

  it('search filters the tree and the tab counts, and marks the hits', async () => {
    const c = view()
    fireEvent.change(c.querySelector('[data-sk-search]')!, { target: { value: 'diagram' } })
    await waitFor(() => expect(texts(c, '[data-sk-skill] .cx-nm')).toEqual(['diagram-style', 'explain']))
    expect(texts(c, '.cx-bar [data-filter]')).toEqual(['All2', 'This factory0', 'Core pack0', 'Visual pack2'])
    expect(texts(c, '[data-sk-tree] mark')).toEqual(['diagram'])
    fireEvent.change(c.querySelector('[data-sk-search]')!, { target: { value: 'zzz-nothing' } })
    await waitFor(() => expect(c.querySelector('[data-sk-none]')?.textContent).toBe('Nothing matches.'))
  })

  it('a folder closes and opens', () => {
    const c = view()
    expect(c.querySelector('[data-sk-skill="conventions"]')).toBeTruthy()
    click(c, '[data-sk-dir="/This factory"]')
    expect(c.querySelector('[data-sk-skill="conventions"]')).toBeNull()
    click(c, '[data-sk-dir="/This factory"]')
    expect(c.querySelector('[data-sk-skill="conventions"]')).toBeTruthy()
  })

  it('the list sorts by Name, Source and Used by', () => {
    const c = view()
    click(c, '[data-view="list"]')
    expect(texts(c, '.cx-lh [data-sort]')).toEqual(['Name ↑', 'Source', 'Used by'])
    expect(texts(c, '[data-sk-skill] .cx-nm').slice(0, 2)).toEqual(['big-handbook', 'checks'])
    click(c, '[data-sort="used"]')
    expect(texts(c, '[data-sk-skill] .cx-nm')[0]).toBe('checks')
    expect(texts(c, '[data-sk-used]')[0]).toBe('4')
    expect(c.querySelector('[data-sort="used"]')?.textContent).toBe('Used by ↓')
  })

  it('Tools: in runs with the workers, for your agents, allowed or not', () => {
    const c = view()
    click(c, '.sk-top [data-filter="tools"]')
    expect(texts(c, '[data-tool-group] .sk-h')).toEqual(['In runs · 3', 'For your agents · 4'])
    const row = (n: string) => c.querySelector(`[data-tool="${n}"]`)!
    // Not gated by ceilings.tools (null): no label. Gated: Allowed or not.
    expect(row('get_step_input').querySelector('.sk-tu')?.textContent).toBe('every step')
    expect(row('raise').querySelector('[data-allowed]')?.textContent).toBe('Allowed')
    expect(row('read_ci_log').querySelector('[data-allowed]')?.textContent).toBe('Not allowed by ceilings.tools')
    expect(row('status').querySelector('[data-allowed]')).toBeNull()
    expect(c.querySelector('[data-tools-count]')?.textContent).toBe('7 tools')
    expect(c.textContent).not.toMatch(/MCP servers/)
  })

  it('an empty catalogue says so', () => {
    const c = view({ pin: [], control: { repo: null, ref: 'x' }, skills: [], skillsTruncated: false, tools: [], mode: 'legacy' })
    expect(c.querySelector('[data-sk-none]')?.textContent).toBe('The factory lists no skills.')
    click(c, '.sk-top [data-filter="tools"]')
    expect(c.querySelector('[data-sk-no-tools]')).toBeTruthy()
  })

  it('off, not-found, unavailable, failed and not live', async () => {
    const cases: [number, unknown, string][] = [
      [404, { error: { code: 'not-found', message: 'no such action' } }, '[data-skills-off]'],
      [404, { error: { code: 'not-found', message: 'no such app' } }, '[data-read-unavailable="skills"]'],
      [503, { error: { code: 'unavailable', message: 'x' } }, '[data-skills-unavailable]'],
      [500, 'oops', '[data-read-unavailable="skills"]'],
    ]
    for (const [status, body, sel] of cases) {
      const { f } = answering(body, status)
      const { container: c } = render(<AppSkills app="nope" live f={f} />)
      await waitFor(() => expect(c.querySelector(sel)).toBeTruthy())
      cleanup()
    }
    const { f, calls } = answering(SKILLS_ANSWER)
    const c = render(<AppSkills app="shop" live={false} f={f} />).container
    await act(async () => {})
    expect(c.querySelector('[data-not-live]')).toBeTruthy()
    expect(calls).toEqual([])
  })
})
