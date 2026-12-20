// POST /v1/agents (`agents`): the Agents screen's types. Hand-written from the factory's Agents spec until the api
// contract (A1) merges; then docs/api/v1-schemas.json is regenerated and src/api.test.ts checks the fixture against it.
// Every value is the factory's, read from code (packs, blueprint, effective config, the run log): the console only
// shows it. `toAgents` (src/agents.ts) reads the answer defensively.

/** agents input: the app whose stats, live step, per-app statuses and app skills to read. The rest is factory-wide. */
export interface AgentsInput { app: string }

/** Where a definition was read from: the control repo at the applied commit (OFS) or a pinned pack at its lock commit. */
export interface AgentSource { repo: string; ref: string; path: string; url: string | null }

export type AgentKind = 'charter' | 'composed' | 'engine'
export type AgentStatus = 'active' | 'off' | 'unknown'
export type LaneRole = 'agent' | 'intake' | 'session-review' | 'scan' | 'maintenance'
export type LayerKind = 'stage-prompt' | 'kit-text' | 'charter' | 'skill' | 'checks-rule' | 'raise-skill' | 'pack-skill' | 'app-skill'

/** A stage's turn limit: fixed, a range (verify), the runner's own limit, or not reported. */
export type AgentTurns = { fixed: number } | { min: number; max: number } | 'runner' | null

export interface AgentStage {
  id: string
  name: string
  /** Steps of this stage that started in the last 30 days for the input app; null: not counted on its own. */
  steps30d: number | null
  medianMs: number | null
  /** The stage whose count includes this one (review is counted with verify); null: none. */
  countedWith: string | null
  builtinTools: string[]
  mcp: boolean
  turns: AgentTurns
  /** What a step of this stage may write; null: nothing. */
  writeScope: string | null
}

export interface AgentGate { stage: string; id: string; when: string | null }

export interface AgentLayer {
  kind: LayerKind
  /** skill: its name; app-skill and pack-skill: `pack:skill`; stage-prompt, kit-text, charter: a path; checks-rule, raise-skill: a fixed id. */
  ref: string
  path: string | null
  url: string | null
  /** skill: its frontmatter description; others: '' (the console prints fixed copy). */
  description: string
  /** Launch-added layers: when the launcher adds it. */
  condition: string | null
  /** stage-prompt and kit-text: the text, masked and capped like the charter. */
  body: string | null
  truncated: boolean
  /** app-skill: the apps that attach it. */
  apps: string[]
}

export interface AgentCharter { path: string; sourcePath: string; url: string | null; body: string; truncated: boolean }

export interface AgentTool { name: string; allowed: boolean | null; reason: string | null }

export interface AgentAutonomy {
  fixSteps: number | null; conflictSteps: number | null; reviewFixOn: string[] | null; raisedPerDay: number | null; openRaised: number | null
}

export interface AgentLane { name: string; triggers: string[]; role: LaneRole; maxOpenPRs: number | null }

export interface AgentLive { key: string; stage: string | null; startedAt: string | null }

export interface AgentRow {
  id: string
  pack: string | null
  agentRef: string | null
  workerRole: string | null
  kind: AgentKind
  description: string
  definedIn: AgentSource
  status: AgentStatus
  statusReason: string
  stages: AgentStage[]
  /** Worker ids, or `start` / `end`. */
  from: string[]
  next: string[]
  gates: AgentGate[]
  layers: AgentLayer[]
  charter: AgentCharter | null
  tools: AgentTool[]
  autonomy: AgentAutonomy | null
  lanes: AgentLane[]
  /** A fixed line for an agent with no lane ("starts when someone asks"). */
  startsWith: string | null
  live: AgentLive | null
}

export interface AgentsRunner {
  harness: string
  harnessVersion: string
  modelTier: string
  modelId: string | null
  route: string | null
  plan: string | null
  /** For build, fix and onboard steps only. */
  maxTurns: number
  timeoutMinutes: number
  maxBudgetUsd: number | null
  sandbox: { isolation: string; egress: string; allowHosts: string[]; delivered: boolean } | null
  next: { harness: string; modelTier: string } | null
}

export interface AgentsResponse {
  mode: 'legacy' | 'ofs'
  /** Pinned packs only. */
  packs: { name: string; pin: string }[]
  /** Known add-on packs that are not pinned: their workers are not listed. */
  unpinnedPacks: string[]
  runner: AgentsRunner
  /** More than 64 agents: only the first are listed. */
  agentsTruncated: boolean
  agents: AgentRow[]
}
