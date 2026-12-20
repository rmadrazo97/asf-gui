// POST /v1/pipeline (`pipeline`): HAND-WRITTEN types, until docs/api/v1-schemas.json carries the action.
//
// The factory's `pipeline` read is being built to the Pipeline screen's contract and is not deployed yet, so its JSON
// Schema is not vendored. These types follow that contract field for field. Once the factory merges the read,
// regenerate docs/api/v1-schemas.json (docs/api/README.md), move these types into src/api.ts beside the other /v1
// shapes, and let src/api.test.ts check them and src/fixtures/v1-pipeline.ts against the schema.

/** pipeline input: the app whose stats to count. The blueprint itself is factory-wide. */
export interface PipelineInput { app: string }

/** Where the YAML was read from, for the Source line and the Edit in GitHub link. */
export interface PipelineSource {
  /** `.factory/factory.yaml` (the control repo, key `blueprint`) or the pinned pack file, e.g. `packs/core/ofs/blueprint.yaml`. */
  path: string
  /** `owner/name` of the repo holding `path`; null when not known. */
  repo: string | null
  /** The commit the text was read at. */
  ref: string
  /** `https://github.com/<repo>/blob/<ref>/<path>` when known, else null. */
  url: string | null
}

/** A gate: a person decides at this stage when `when` holds. */
export interface PipelineGate { id: string; when: string; prompt: string; outputs: string | null }

/** One edge out of a stage, in file order; the first whose `when` holds is taken. `when: null` is "always". */
export interface PipelineEdge { stage: string; when: string | null }

export interface PipelineStage {
  id: string
  displayName: string
  description: string
  worker: string
  /** `prompt.file`. */
  prompt: string | null
  /** `x-asf.compose`. */
  compose: string[]
  gates: PipelineGate[]
  /** `to: verify` comes as `[{stage: 'verify', when: null}]`. */
  to: PipelineEdge[]
  /** 1-based inclusive line range of this stage in `yaml`; null when not known. */
  lines: [number, number] | null
}

export interface PipelineWorker { description: string | null; role: string | null; agentRef: string | null }

/** One step outcome, oldest first. */
export type PipelineOutcome = 'passed' | 'failed' | 'waiting' | 'running'

/** A stage's counts for this app. */
export interface PipelineStats {
  /** Steps of the mapped kind that started in the last 30 days. */
  steps30d: number
  /** Runs at this stage now (a running step, or for `merge` runs in the review wait). */
  live: number
  /** Median duration of finished steps in the window; null when none finished. */
  medianMs: number | null
  /** The last 12 at most, oldest first. */
  recent: PipelineOutcome[]
  /** True for a wait with no step (`merge`, the review wait): `live` counts the runs waiting there. Absent on an older factory. */
  wait?: boolean
  /** Other stages whose steps are counted here (verify includes `review`); their own stats are null. Absent: none. */
  includes?: string[]
}

export interface PipelineResponse {
  source: PipelineSource
  /** The blueprint block of the file the diagram is drawn from (at most 64 KiB). */
  yaml: string
  /** The file line `yaml` starts on; stage `lines` are in file numbering. Absent (an older factory): 1. */
  firstLine?: number
  truncated: boolean
  /** `blueprint.worker`: the orchestrator. */
  worker: string
  /** `blueprint.start.to`. */
  start: string
  /** In file order. */
  stages: PipelineStage[]
  /** More stages than the read sends (200): only the first are listed. Absent: false. */
  stagesTruncated?: boolean
  workers: Record<string, PipelineWorker>
  /** By stage id. Null: no step kind maps to the stage, so it is not counted separately (never a made-up 0). */
  stats: Record<string, PipelineStats | null>
}
