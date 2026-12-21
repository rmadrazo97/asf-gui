// An example answer of POST /v1/skills for the Skills & tools screen's tests and the e2e stub factory. Every name,
// description and body here is invented for the example (illustrative skills of a made-up factory), in the shape the
// factory's `skills` read sends: local skills (listed and not listed by an app), core and visual pack skills and
// worker kits, run and MCP tools (only the gated run tools say allowed or not; the rest are null, as the factory sends
// them), skills with a problem, and one skill whose size the factory does not know (null bytes).
import type { SkillRow, SkillsResponse, ToolRow } from '../skillsApi.ts'

export const CONTROL_REF = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
export const PACK_REF = '0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6'
const CONTROL = 'example/factory-control'
const PACKS = 'example/factory-packs'

const blob = (repo: string, ref: string, path: string) => `https://github.com/${repo}/blob/${ref}/${path}`
const none = { stages: [], workers: [], apps: [] }

function local(id: string, description: string, body: string, extra: Partial<SkillRow> = {}): SkillRow {
  const path = `.factory/skills/${id}/SKILL.md`
  return {
    id, ref: id, source: 'local', pack: null, kind: 'skill', path, url: blob(CONTROL, CONTROL_REF, path), description, body,
    truncated: false, bytes: body.length + 120, loaded: true, usedBy: none, problem: null, ...extra,
  }
}

function pack(alias: string, id: string, description: string, body: string, extra: Partial<SkillRow> & { worker?: string } = {}): SkillRow {
  const { worker, ...rest } = extra
  const path = worker ? `packs/${alias}/ofs/workers/${worker}/skills/${id}/SKILL.md` : `packs/${alias}/ofs/skills/${id}/SKILL.md`
  return {
    id, ref: `${alias}:${id}`, source: 'pack', pack: alias, kind: worker ? 'kit' : 'skill', path, url: blob(PACKS, PACK_REF, path),
    description, body, truncated: false, bytes: body.length + 140, loaded: true, usedBy: none, problem: null, ...rest,
  }
}

export const SKILLS: SkillRow[] = [
  local('release-notes', 'Writes a short, plain release note for each merged change.', [
    '# Release notes', '', 'Write one note per merged change, for the people who use the app.', '',
    '## Steps', '- Read the change and its brief.', '- Say what changed for a user in one or two sentences.', '- Leave out internal names.', '',
    'Keep it under **80 words**. Use `Added`, `Changed` or `Fixed` as the first word.',
  ].join('\n'), { usedBy: { stages: [], workers: [], apps: ['shop'] } }),
  local('conventions', 'House rules for code style in this factory\'s apps.', [
    '# Conventions', '', '- Prefer small functions with one job.', '- Name things for what they are.', '- Tests sit next to the code they test.',
  ].join('\n'), { loaded: false }),
  local('verify-shop', 'Checks a change to the example shop app before review.', [
    '# Verify the shop', '', '1. Run the unit tests.', '2. Open the cart page and add one item.', '3. Say what you saw.',
  ].join('\n'), { loaded: false }),
  local('big-handbook', 'A long handbook kept as one skill.', '# Handbook\n\nThe first part of a long handbook.', {
    truncated: true, bytes: 70_000, problem: 'over the size limit: cut at 64 KiB', usedBy: { stages: [], workers: [], apps: ['shop'] },
  }),
  local('odd-notes', 'Notes the factory would not show.', '', { problem: 'hidden text found: the body is not shown', loaded: false }),
  pack('core', 'kit-triage', 'How the triage worker turns one request into a brief.', [
    '# Triage', '', 'Read the request. Write a brief with a title, the intent and what done looks like.', '',
    '```', 'title: one line', 'intent: why it matters', '```',
  ].join('\n'), { worker: 'triage', usedBy: { stages: ['triage'], workers: ['triage'], apps: [] } }),
  pack('core', 'kit-spec', 'How the spec worker writes a spec from an accepted brief.', '# Spec\n\nWrite what to build, and how to check it.', {
    worker: 'spec', usedBy: { stages: ['spec'], workers: ['spec'], apps: [] },
  }),
  pack('core', 'kit-review', 'What the reviewer looks for in a change.', '# Review\n\n- Does it do what the brief says?\n- Is it tested?', {
    worker: 'reviewer', usedBy: { stages: ['review'], workers: ['reviewer'], apps: [] },
  }),
  pack('core', 'checks', 'Keep every check honest: fix the code, never the check.', [
    '# Checks', '', 'When a check fails, fix what it points at.', '', '- Do not turn a check off.', '- Do not skip a test.',
  ].join('\n'), { usedBy: { stages: ['build', 'fix'], workers: [], apps: ['shop', 'docs-site'] } }),
  pack('core', 'raise-findings', 'When and how to raise a finding for a person.', '# Raise\n\nRaise a risk you cannot decide on alone.', {
    usedBy: { stages: [], workers: ['builder'], apps: [] },
  }),
  pack('core', 'verify', 'A general way to check a change against its brief.', '# Verify\n\nCheck each point of the brief, one by one.', { loaded: false }),
  pack('visual', 'explain', 'Draws a small diagram that explains a change.', '# Explain\n\nDraw the parts that changed and how they connect.', {
    usedBy: { stages: [], workers: [], apps: ['shop'] },
  }),
  pack('visual', 'diagram-style', 'The colours and shapes diagrams use.', '# Diagram style\n\nBoxes for parts, arrows for calls.', { loaded: false, bytes: null }),
]

export const TOOLS: ToolRow[] = [
  { name: 'get_step_input', group: 'run', description: 'Reads the step\'s task: the brief, the review text, the check results.', workers: ['*'], path: null, allowed: null },
  { name: 'raise', group: 'run', description: 'Raises a finding for a person to decide.', workers: ['builder', 'scanner'], path: 'packs/core/ofs/workers/builder/worker.md', allowed: true },
  { name: 'read_ci_log', group: 'run', description: 'Reads the log of a failed check.', workers: ['fixer'], path: 'packs/core/ofs/workers/fixer/worker.md', allowed: false },
  { name: 'request', group: 'mcp', description: 'Sends a new request to the factory.', workers: [], path: 'packages/api/src/actions.ts', allowed: null },
  { name: 'status', group: 'mcp', description: 'Shows the state of every item.', workers: [], path: 'packages/api/src/actions.ts', allowed: null },
  { name: 'needs_you', group: 'mcp', description: 'Lists what waits for a person.', workers: [], path: 'packages/api/src/actions.ts', allowed: null },
  { name: 'whoami', group: 'mcp', description: 'Says who the caller is.', workers: [], path: 'packages/api/src/actions.ts', allowed: null },
]

export const SKILLS_ANSWER: SkillsResponse = {
  pin: [{ pack: 'core', ref: PACK_REF }, { pack: 'visual', ref: PACK_REF }],
  control: { repo: CONTROL, ref: CONTROL_REF },
  skills: SKILLS,
  skillsTruncated: false,
  tools: TOOLS,
  mode: 'ofs',
}

/** The stub factory's answer: the example for the apps it knows, null (not-found) for any other. */
export const skillsFor = (app: unknown): SkillsResponse | null => (app === 'shop' || app === 'docs-site' ? SKILLS_ANSWER : null)
