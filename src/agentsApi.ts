// POST /v1/agents (`agents`): the Agents screen's types, as the factory's contract A1 (`core/packages/api/src/agents.ts`)
// declares them. docs/api/v1-schemas.json is generated from A1's head (092f924b, not merged yet) and src/api.test.ts
// checks the fixture against it: regenerate both once A1 merges. Every value is the factory's, read from code (packs,
// blueprint, effective config, the run log): the console only shows it. `toAgents` (src/agents.ts) reads the answer
// defensively.

/** agents input: the app whose stats, live steps, per-app statuses and app skills to read. The rest is factory-wide. */
export interface AgentsInput { app: string }

/** Where a definition was read from: `repo` null when it is not a GitHub repo; `url` null when unknown. */
export interface AgentSource { repo: string | null; ref: string; path: string; url: string | null }

export type AgentKind = 'charter' | 'composed' | 'engine'
export type AgentStatus = 'active' | 'off' | 'unknown'
export type LaneRole = 'agent' | 'intake' | 'session-review' | 'scan' | 'maintenance'
export type LayerKind = 'stage-prompt' | 'kit-text' | 'charter' | 'skill' | 'checks-rule' | 'raise-skill' | 'pack-skill' | 'app-skill'
export type HarnessHost = 'sandbox' | 'seat-box'

/** A step's turns: fixed, a range picked per step (triage, verify), the runner's `maxTurns`, or null (no model step). */
export type AgentTurns = { fixed: number } | { min: number; max: number } | 'runner' | null

/** `repo`: any path but the forbidden ones; a list: the only globs it may change; null: it publishes nothing. */
export type WriteScope = 'repo' | string[] | null

export interface AgentStage {
  id: string
  name: string
  /** The step kind it runs; null: no model step (an engine stage). */
  stepKind: string | null
  /** Steps of this stage that started in the last 30 days for the input app; null: not counted on its own. */
  steps30d: number | null
  medianMs: number | null
  /** The stage whose count includes this one (review is counted with verify); null: none. */
  countedWith: string | null
  /** `--tools` on the runner's harness host. */
  builtinTools: string[]
  /** The factory MCP door's tools by name (the per-launch `raise` is in the agent's `tools`). */
  mcpTools: string[]
  /** The MCP door is configured for this stage's steps. */
  mcp: boolean
  turns: AgentTurns
  writeScope: WriteScope
}

/** A gate on one of the agent's stages; `when`: the raw `asf:` predicate key (null: it always waits). */
export interface AgentGate { stage: string; id: string; when: string | null }

export interface AgentLayer {
  kind: LayerKind
  /** A skill's config name (`core:verify`), a file's path, or the fixed id of a launch-added rule. */
  ref: string
  path: string | null
  url: string | null
  /** A skill's frontmatter description; '' otherwise (the console prints fixed copy). */
  description: string
  /** When the launcher adds it; null: always. */
  condition: string | null
  /** The agent's stages it joins. */
  stages: string[]
  /** The text, masked and cut; null: not served for this kind. */
  body: string | null
  truncated: boolean
  /** Why the text is not shown (hidden text, unreadable, over its size); null: nothing withheld. */
  problem: string | null
  /** app-skill: the apps that attach it. */
  apps: string[]
}

/** `path`: the file the launch reads; `sourcePath`: where it is edited (null when unknown). */
export interface AgentCharter { path: string; sourcePath: string | null; url: string | null; body: string; truncated: boolean; problem: string | null }

export interface AgentTool { name: string; allowed: boolean | null; reason: string | null }

export interface AgentAutonomy {
  fixSteps: number | null; conflictSteps: number | null; reviewFixOn: string[] | null; raisedPerDay: number | null; openRaised: number | null
}

export interface AgentLane { name: string; triggers: string[]; role: LaneRole; maxOpenPRs: number | null }

/** A step of the agent's running now for this app; `stage` and `startedAt` null when they cannot be told. */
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
  /** A fixed line for an agent no lane runs (how it starts); null when it has a lane. */
  startsWith: string | null
  /** Its steps running now for this app (up to four slots). */
  live: AgentLive[]
}

/** What the sandbox adapter delivers. */
export interface SandboxDelivered { isolation: string; egress: string }

export interface AgentsRunner {
  harness: string
  harnessVersion: string
  modelTier: string
  modelId: string | null
  route: string | null
  plan: string | null
  /** `seat, uncounted` on the seat route; null otherwise. */
  spendNote: string | null
  /** For build, fix and onboard steps only. */
  maxTurns: number
  timeoutMinutes: number
  maxBudgetUsd: number | null
  /** Where the harness runs on the selected route; null: the route is not wired. */
  host: HarnessHost | null
  /** The lane's request, and what the adapter delivers (null: no sandbox configured). */
  sandbox: { isolation: string; egress: string; allowHosts: string[]; delivered: SandboxDelivered | null } | null
  next: { harness: string; harnessVersion: string; modelTier: string } | null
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
