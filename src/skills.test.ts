import { describe, expect, it } from 'vitest'
import { PACK_REF, SKILLS_ANSWER } from './fixtures/v1-skills.ts'
import {
  allowedText, buildSkillTree, DEFAULT_SK_SORT, listCutText, matches, nextSkSort, NOT_ALLOWED, NOT_ATTACHED, NOT_LOADED_LOCAL, packTab, shownSkills, sizeText, skillRef,
  skillTabs, sortSkills, sourceLabel, statusLines, toCatalogue, toolGroups, toolsSourceFile, toolUsers, usedChips, usedCount, type SkTree,
} from './skills.ts'
import type { SkillRow, SkillsResponse } from './skillsApi.ts'

const CAT = toCatalogue(SKILLS_ANSWER)
const byId = (id: string) => CAT.skills.find(s => s.id === id)!
const ids = (list: { id: string }[]) => list.map(s => s.id)

/** The tree as [depth, name] lines, folders with their hint and count. */
function lines(nodes: SkTree[], depth = 0): string[] {
  return nodes.flatMap(n => n.type === 'file' ? [`${'  '.repeat(depth)}${n.name}`]
    : [`${'  '.repeat(depth)}${n.name}${n.hint ? ` (${n.hint})` : ''} [${n.count}]`, ...lines(n.children, depth + 1)])
}

const row = (p: Partial<SkillRow>): SkillRow => ({
  id: 'x', ref: 'x', source: 'local', pack: null, kind: 'skill', path: `.factory/skills/${p.id ?? 'x'}/SKILL.md`, url: null, description: '', body: '',
  truncated: false, bytes: 0, loaded: true, usedBy: { stages: [], workers: [], apps: [] }, problem: null, ...p,
})
const answer = (skills: SkillRow[], extra: Partial<SkillsResponse> = {}): SkillsResponse =>
  ({ pin: [], control: { repo: null, ref: 'c0ffee0' }, skills, skillsTruncated: false, tools: [], mode: 'ofs', ...extra })

describe('reading the answer', () => {
  it('keeps every fixture skill and tool, with a unique key each', () => {
    expect(CAT.skills).toHaveLength(SKILLS_ANSWER.skills.length)
    expect(new Set(CAT.skills.map(s => s.key)).size).toBe(CAT.skills.length)
    expect(CAT.tools).toHaveLength(SKILLS_ANSWER.tools.length)
    expect(CAT.mode).toBe('ofs')
    expect(CAT.pins.get('core')).toBe(PACK_REF)
  })

  it('reads a junk answer as an empty catalogue, and drops rows it cannot name', () => {
    for (const raw of [null, 1, 'x', [], { skills: 'no', tools: {} }]) {
      const c = toCatalogue(raw)
      expect([c.skills, c.tools, c.pins.size, c.mode, c.control]).toEqual([[], [], 0, null, { repo: null, ref: null }])
    }
    const c = toCatalogue({ skills: [null, 3, {}, { path: 'a/b/SKILL.md' }, { id: 'ok', usedBy: { stages: ['s', 4], apps: 'no' }, bytes: -1 }], tools: [{}, { name: 't', allowed: 'yes' }] })
    expect(ids(c.skills)).toEqual(['b', 'ok'])
    expect(c.skills[1]?.usedBy).toEqual({ stages: ['s'], workers: [], apps: [] })
    // An odd size is unknown, not 0.
    expect(c.skills[1]?.bytes).toBeNull()
    expect(c.skills[1]?.loaded).toBe(true)
    expect(c.tools).toEqual([{ name: 't', group: 'run', description: '', workers: [], path: null, allowed: null }])
    expect(c.skillsTruncated).toBe(false)
  })

  it('a null size stays null, a real 0 stays 0; skillsTruncated is read only when it is true', () => {
    const c = toCatalogue({ ...answer([row({ id: 'a', bytes: null }), row({ id: 'b', bytes: 0 })]), skillsTruncated: true })
    expect(c.skills.map(s => s.bytes)).toEqual([null, 0])
    expect(c.skillsTruncated).toBe(true)
    expect(toCatalogue({ ...answer([]), skillsTruncated: 'yes' }).skillsTruncated).toBe(false)
    expect(CAT.skillsTruncated).toBe(false)
    expect([listCutText(500), listCutText(1)]).toEqual(['Only the first 500 skills are listed.', 'Only the first 1 skill is listed.'])
  })

  it('ids that are Object.prototype members are plain rows', () => {
    const c = toCatalogue(answer([row({ id: '__proto__' }), row({ id: 'constructor' }), row({ id: 'toString', source: 'pack', pack: '__proto__', path: 'p/SKILL.md' })],
      { pin: [{ pack: '__proto__', ref: 'abc' }] }))
    expect(ids(c.skills)).toEqual(['__proto__', 'constructor', 'toString'])
    expect(lines(buildSkillTree(c.skills, c))).toEqual([
      'This factory (.factory/skills) [2]', '  __proto__', '  constructor', 'Packs (pinned @abc) [1]', '  __proto__ [1]', '    toString',
    ])
    expect(skillTabs(c).map(t => t.value)).toEqual(['all', 'local', 'pack:__proto__'])
  })

  it('two rows with the same source, pack and path still get their own keys', () => {
    const c = toCatalogue(answer([row({ id: 'a' }), row({ id: 'a' })]))
    expect(c.skills.map(s => s.key)).toEqual([c.skills[0]?.key, `${c.skills[0]?.key}#2`])
  })
})

describe('tabs and search', () => {
  it('All, This factory, then one tab per pack, from the data', () => {
    expect(skillTabs(CAT)).toEqual([
      { value: 'all', label: 'All' }, { value: 'local', label: 'This factory' },
      { value: 'pack:core', label: 'Core pack' }, { value: 'pack:visual', label: 'Visual pack' },
    ])
    expect(ids(shownSkills(CAT, 'local', ''))).toEqual(['release-notes', 'conventions', 'verify-shop', 'big-handbook', 'odd-notes'])
    expect(ids(shownSkills(CAT, packTab('visual'), ''))).toEqual(['explain', 'diagram-style'])
  })

  it('a pack no pin names still gets a tab, and a pack called "all" does not take over All', () => {
    const c = toCatalogue(answer([row({ id: 'x', source: 'pack', pack: 'extra' }), row({ id: 'y', source: 'pack', pack: 'all' }), row({ id: 'z', source: 'pack', pack: null })]))
    expect(skillTabs(c).map(t => [t.value, t.label])).toEqual([['all', 'All'], ['local', 'This factory'], ['pack:extra', 'Extra pack'], ['pack:all', 'All pack'], ['pack:?', 'Unnamed pack']])
    expect(ids(shownSkills(c, 'pack:all', ''))).toEqual(['y'])
    expect(shownSkills(c, 'all', '')).toHaveLength(3)
    // An unknown pack has no pin: no ref is claimed.
    expect(skillRef(c.skills[0]!, c)).toBeNull()
    expect(lines(buildSkillTree(c.skills, c))).toEqual(['Packs [3]', '  all (not pinned) [1]', '    y', '  extra (not pinned) [1]', '    x', '  unnamed pack (not pinned) [1]', '    z'])
  })

  it('search is any case over names, descriptions and bodies', () => {
    expect(ids(shownSkills(CAT, 'all', 'RELEASE'))).toEqual(['release-notes'])
    expect(ids(shownSkills(CAT, 'all', 'arrows for calls'))).toEqual(['diagram-style'])
    expect(ids(shownSkills(CAT, 'all', 'honest'))).toEqual(['checks'])
    expect(shownSkills(CAT, 'all', '   ')).toHaveLength(CAT.skills.length)
    expect(shownSkills(CAT, 'local', 'diagram')).toEqual([])
    expect(matches(byId('checks'), '.*')).toBe(false)
  })
})

describe('the tree', () => {
  it('This factory first, then Packs pinned at the one ref, each pack with its worker kits first', () => {
    expect(lines(buildSkillTree(CAT.skills, CAT))).toEqual([
      'This factory (.factory/skills) [5]', '  big-handbook', '  conventions', '  odd-notes', '  release-notes', '  verify-shop',
      `Packs (pinned @${PACK_REF.slice(0, 7)}) [8]`,
      '  core [6]', '    Worker kits [3]', '      kit-review', '      kit-spec', '      kit-triage', '    checks', '    raise-findings', '    verify',
      '  visual [2]', '    diagram-style', '    explain',
    ])
  })

  it('one pack pinned and one not: no Packs-wide pin, each pack says its own', () => {
    const c = toCatalogue(answer([row({ id: 'x', source: 'pack', pack: 'core' }), row({ id: 'y', source: 'pack', pack: 'extra' })], { pin: [{ pack: 'core', ref: '1111111aaaa' }] }))
    expect(lines(buildSkillTree(c.skills, c))).toEqual(['Packs [2]', '  core (pinned @1111111) [1]', '    x', '  extra (not pinned) [1]', '    y'])
    // A search that shows only the pinned pack does not move the hint up to Packs.
    expect(lines(buildSkillTree(shownSkills(c, 'all', 'x'), c))).toEqual(['Packs [1]', '  core (pinned @1111111) [1]', '    x'])
  })

  it('packs pinned at different refs say their own pin', () => {
    const c = toCatalogue({ ...SKILLS_ANSWER, pin: [{ pack: 'core', ref: '1111111aaaa' }, { pack: 'visual', ref: '2222222bbbb' }] })
    expect(lines(buildSkillTree(c.skills, c)).filter(l => l.includes('pinned'))).toEqual(['  core (pinned @1111111) [6]', '  visual (pinned @2222222) [2]'])
  })

  it('a search leaves out empty folders', () => {
    expect(lines(buildSkillTree(shownSkills(CAT, 'all', 'triage'), CAT))).toEqual([
      `Packs (pinned @${PACK_REF.slice(0, 7)}) [1]`, '  core [1]', '    Worker kits [1]', '      kit-triage',
    ])
  })

  it('an empty catalogue has no tree, no pack tabs and no tools', () => {
    const c = toCatalogue(answer([]))
    expect(buildSkillTree(c.skills, c)).toEqual([])
    expect(skillTabs(c).map(t => t.value)).toEqual(['all', 'local'])
    expect(toolGroups(c.tools).map(g => g.tools.length)).toEqual([0, 0])
  })

  it('500 skills build and sort quickly', () => {
    const many = Array.from({ length: 500 }, (_, i) => row(i % 2
      ? { id: `skill-${i}`, source: 'pack', pack: `p${i % 7}`, kind: i % 3 ? 'skill' : 'kit', path: `packs/p${i % 7}/ofs/skills/skill-${i}/SKILL.md`, body: 'x'.repeat(2000), usedBy: { stages: [], workers: [], apps: i % 5 ? [] : ['shop'] } }
      : { id: `skill-${i}`, body: 'y'.repeat(2000) }))
    const c = toCatalogue(answer(many))
    const t0 = performance.now()
    const tree = buildSkillTree(shownSkills(c, 'all', 'skill-4'), c)
    const sorted = sortSkills(c.skills, { key: 'used', dir: -1 })
    expect(performance.now() - t0).toBeLessThan(500)
    expect(c.skills).toHaveLength(500)
    expect(tree.length).toBeGreaterThan(0)
    expect(usedCount(sorted[0]!)).toBe(1)
    expect(skillTabs(c)).toHaveLength(2 + 7)
  })
})

describe('the list', () => {
  it('sorts by name, source or uses, and a click on the same column flips it', () => {
    expect(ids(sortSkills(CAT.skills, DEFAULT_SK_SORT)).slice(0, 3)).toEqual(['big-handbook', 'checks', 'conventions'])
    expect(ids(sortSkills(CAT.skills, { key: 'name', dir: -1 })).slice(0, 2)).toEqual(['verify-shop', 'verify'])
    expect(ids(sortSkills(CAT.skills, { key: 'used', dir: -1 })).slice(0, 2)).toEqual(['checks', 'kit-review'])
    expect(sortSkills(CAT.skills, { key: 'source', dir: 1 }).map(sourceLabel).slice(0, 1)).toEqual(['core pack'])
    expect(nextSkSort(DEFAULT_SK_SORT, 'name')).toEqual({ key: 'name', dir: -1 })
    expect(nextSkSort(DEFAULT_SK_SORT, 'used')).toEqual({ key: 'used', dir: -1 })
    expect(nextSkSort(DEFAULT_SK_SORT, 'source')).toEqual({ key: 'source', dir: 1 })
  })
})

describe('the viewer\'s words', () => {
  it('used by: stages, workers and apps, as the factory sent them', () => {
    expect(usedChips(byId('checks'))).toEqual([
      { kind: 'stage', value: 'build' }, { kind: 'stage', value: 'fix' }, { kind: 'app', value: 'shop' }, { kind: 'app', value: 'docs-site' },
    ])
    expect(usedChips(byId('kit-triage'))).toEqual([{ kind: 'stage', value: 'triage' }, { kind: 'worker', value: 'triage' }])
    // No guess from the name: verify-shop is not "used by shop".
    expect(usedChips(byId('verify-shop'))).toEqual([])
  })

  it('not loaded, not attached, and the factory\'s problem', () => {
    expect(statusLines(byId('conventions'))).toEqual([{ text: NOT_LOADED_LOCAL, tone: 'mute' }])
    expect(statusLines(byId('verify'))).toEqual([{ text: NOT_ATTACHED, tone: 'mute' }])
    expect(statusLines(byId('odd-notes'))).toEqual([{ text: NOT_LOADED_LOCAL, tone: 'mute' }, { text: 'Problem: hidden text found: the body is not shown', tone: 'bad' }])
    expect(statusLines(byId('release-notes'))).toEqual([])
    expect([NOT_LOADED_LOCAL, NOT_ATTACHED]).toEqual(['Not loaded: no app lists it', 'Available, not attached'])
  })

  it('the ref a skill was read at: its pack pin, or the control repo\'s applied commit', () => {
    expect(skillRef(byId('checks'), CAT)).toBe(PACK_REF)
    expect(skillRef(byId('conventions'), CAT)).toBe(SKILLS_ANSWER.control.ref)
    expect(sizeText(1536)).toBe('1.5 KB')
    expect(sizeText(0)).toBe('0.0 KB')
    expect(sizeText(null)).toBeNull()
  })
})

describe('tools', () => {
  it('in runs and for your agents, each with who gets it and whether it is allowed', () => {
    const [run, mcp] = toolGroups(CAT.tools)
    expect([run?.title, run?.tools.map(t => t.name)]).toEqual(['In runs', ['get_step_input', 'raise', 'read_ci_log']])
    expect([mcp?.title, mcp?.tools.map(t => t.name)]).toEqual(['For your agents', ['request', 'status', 'needs_you', 'whoami']])
    expect(run?.tools.map(toolUsers)).toEqual(['every step', 'builder · scanner', 'fixer'])
    // Only the gated run tools say allowed or not; get_step_input and the MCP door's are not gated (null).
    expect(run?.tools.map(allowedText)).toEqual([null, 'Allowed', NOT_ALLOWED])
    expect(NOT_ALLOWED).toBe('Not allowed by ceilings.tools')
    expect(mcp?.tools.map(allowedText)).toEqual([null, null, null, null])
    expect(allowedText({ name: 'x', group: 'mcp', description: '', workers: [], path: null, allowed: null })).toBeNull()
    expect(toolUsers({ name: 'x', group: 'run', description: '', workers: [], path: null, allowed: null })).toBe('no worker lists it')
  })
  it('says where run tools are set by the factory mode, and nothing when the mode is unknown', () => {
    const lede = (m: 'legacy' | 'ofs' | null) => toolGroups(CAT.tools, m)[0]?.lede
    expect(lede('legacy')).toContain("pack agent's spec.tools")
    expect(lede('legacy')).not.toContain('x-asf')
    expect(lede('ofs')).toContain("worker's x-asf.tools")
    expect(lede(null)).toBe('Tools the factory gives an agent during a step.')
    expect(toolGroups(CAT.tools, 'ofs')[1]?.lede).toBe("The factory's MCP door: what your own agents can call.")
    expect(toolsSourceFile('legacy')).toEqual({ file: 'agents/<name>.md', key: 'spec.tools' })
    expect(toolsSourceFile('ofs')).toEqual({ file: 'workers/<id>/worker.md', key: 'x-asf.tools' })
    expect(toolsSourceFile(null)).toBeNull()
  })
})
