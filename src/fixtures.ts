// Live POST /v1/status {"key"} responses, copied from the factory on 2026-12-11 (long brief text trimmed).
// Keep these in the real wire shape: they are what the inbox rules are tested against.
import type { ItemStatusResponse } from "./api.ts"

export const GH100 = {
  "kind": "item",
  "item": {
    "key": "GH-100",
    "app": "asf-gui",
    "state": "in_review",
    "reason": null,
    "title": "Replace the rail footer with a compact block of version links",
    "runState": "waiting",
    "waitKind": "review",
    "tier": "full-review",
    "prNumber": 25,
    "prUrl": "https://github.com/rmadrazo97/asf-gui/pull/25",
    "updatedAt": "2026-12-11T18:22:50.835Z",
    "origin": "person",
    "evidence": null,
    "occurrences": 1,
    "wouldAutoMerge": false,
    "autoMergeBlockers": [
      "not-approve-merge",
      "too-many-lines",
      "verify-not-pass",
      "coverage-unknown"
    ],
    "isolation": "poc-vm",
    "egress": "open",
    "containment": "in-sandbox",
    "deniedEgress": 0,
    "modelRoute": "seat",
    "meterMode": null,
    "spendUsd": null,
    "reportedUsd": null,
    "budgetUsd": null,
    "calls": null,
    "callCap": null,
    "route": "brief",
    "createdAt": "2026-12-11T18:15:16.418Z",
    "parentKey": null
  },
  "brief": {
    "route": "brief",
    "title": "Replace the rail footer with a compact block of version links",
    "intent": "The rail footer now shows the core pack's full 40-character sha, which spills past the rail's width. It also shows the harness version and the sentence 'read…",
    "acceptance": [
      "When the pinned pack ref is a tag, the footer shows the tag, linked to that tag's GitHub release page on the pack's repo.",
      "When the pinned pack ref is a sha, the footer shows only its first 7 characters, linked to the commit page for the full sha on the pack's repo."
    ],
    "questions": [],
    "version": 1,
    "status": "accepted",
    "sha256": "0e034c3817f364ab5799a4b28854b28dc0ef2af10ec4d9ae71b7de870a3b56d1",
    "acceptable": true,
    "expiresAt": "2026-12-25T18:17:13.655Z"
  },
  "run": {
    "id": "62289129-4b1b-418f-ac59-58ba78c43248",
    "state": "waiting",
    "waitKind": "review",
    "reason": null,
    "branch": "factory/GH-100-62289129-4b1b-418f-ac59-58ba78c43248",
    "prNumber": 25,
    "prUrl": "https://github.com/rmadrazo97/asf-gui/pull/25",
    "tier": "full-review",
    "fixSteps": 0,
    "turns": 38,
    "harnessVersion": "2.1.336",
    "modelId": "claude-opus-5-5",
    "createdAt": "2026-12-11T18:17:15.956Z",
    "elapsedMs": 249873,
    "headSha": "f6757649ad533e5a59d58e959ccded0bf63bb226",
    "startFrom": "base",
    "attempts": 0,
    "wouldAutoMerge": false,
    "autoMergeBlockers": [
      "not-approve-merge",
      "too-many-lines",
      "verify-not-pass",
      "coverage-unknown"
    ],
    "isolation": "poc-vm",
    "egress": "open",
    "containment": "in-sandbox",
    "deniedEgress": 0
  },
  "step": {
    "kind": "verify",
    "seq": 4,
    "state": "ok",
    "startedAt": "2026-12-11T18:24:24.486Z",
    "endedAt": "2026-12-11T18:24:53.185Z"
  },
  "events": [
    {
      "id": 2704,
      "at": "2026-12-11T18:15:16.418Z",
      "event": "item.created",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": null,
      "stepId": null,
      "data": {
        "app": "asf-gui",
        "key": "GH-100",
        "requesterId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2706,
      "at": "2026-12-11T18:16:12.354Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "eee7b1d7-bdc2-45a4-9a52-bc86b01c1832",
      "data": {
        "seq": 1,
        "kind": "triage",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2710,
      "at": "2026-12-11T18:17:13.644Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "eee7b1d7-bdc2-45a4-9a52-bc86b01c1832",
      "data": {
        "kind": "triage",
        "state": "ok",
        "turns": 2,
        "wallMs": 61292,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.0877178,
        "permissionDenials": 0
      }
    },
    {
      "id": 2711,
      "at": "2026-12-11T18:17:13.656Z",
      "event": "brief.drafted",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "route": "brief",
        "briefId": "2d221b34-0c74-4841-b2e5-7a30d6dcc621",
        "version": 1,
        "questions": 0,
        "acceptance": 9
      }
    },
    {
      "id": 2712,
      "at": "2026-12-11T18:17:13.656Z",
      "event": "brief.classified",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "kind": "small-feature",
        "risk": "low",
        "floor": "low",
        "briefId": "2d221b34-0c74-4841-b2e5-7a30d6dcc621",
        "classes": [],
        "version": 1,
        "modelRisk": "low"
      }
    },
    {
      "id": 2713,
      "at": "2026-12-11T18:17:13.656Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "to": "triaged",
        "from": "created"
      }
    },
    {
      "id": 2714,
      "at": "2026-12-11T18:17:15.956Z",
      "event": "brief.accepted",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "via": "rule",
        "rule": {
          "index": 0,
          "commit": "954e15c2b07b7d358b1aa007e9344346f354ee4a"
        },
        "sha256": "0e034c3817f364ab5799a4b28854b28dc0ef2af10ec4d9ae71b7de870a3b56d1",
        "briefId": "2d221b34-0c74-4841-b2e5-7a30d6dcc621",
        "version": 1,
        "acceptorId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2715,
      "at": "2026-12-11T18:17:15.956Z",
      "event": "run.created",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "briefId": "2d221b34-0c74-4841-b2e5-7a30d6dcc621",
        "trigger": "request",
        "sessionPr": null,
        "startFrom": "base"
      }
    },
    {
      "id": 2716,
      "at": "2026-12-11T18:17:15.956Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "to": "queued",
        "from": "triaged"
      }
    },
    {
      "id": 2727,
      "at": "2026-12-11T18:18:08.800Z",
      "event": "run.claimed",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "workerId": "asf-service"
      }
    },
    {
      "id": 2728,
      "at": "2026-12-11T18:18:12.520Z",
      "event": "run.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued",
        "waitKind": null
      }
    },
    {
      "id": 2729,
      "at": "2026-12-11T18:18:12.520Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued"
      }
    },
    {
      "id": 2730,
      "at": "2026-12-11T18:18:12.538Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "12609939-3fdb-47b8-85b9-bd55064b5132",
      "data": {
        "seq": 2,
        "kind": "build",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2731,
      "at": "2026-12-11T18:20:06.409Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "12609939-3fdb-47b8-85b9-bd55064b5132",
      "data": {
        "kind": "build",
        "state": "ok",
        "turns": 21,
        "wallMs": 113873,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.6415072,
        "permissionDenials": 0
      }
    },
    {
      "id": 2732,
      "at": "2026-12-11T18:20:13.200Z",
      "event": "publish.done",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "12609939-3fdb-47b8-85b9-bd55064b5132",
      "data": {
        "commit": "f6757649ad533e5a59d58e959ccded0bf63bb226",
        "prNumber": 25,
        "changedPaths": 7
      }
    },
    {
      "id": 2733,
      "at": "2026-12-11T18:20:13.206Z",
      "event": "run.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "to": "waiting",
        "from": "running",
        "waitKind": "ci"
      }
    },
    {
      "id": 2737,
      "at": "2026-12-11T18:20:59.260Z",
      "event": "checks.finished",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "green": true,
        "failed": 0,
        "headSha": "f6757649ad533e5a59d58e959ccded0bf63bb226",
        "pending": 0
      }
    },
    {
      "id": 2738,
      "at": "2026-12-11T18:21:00.136Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "fa372fb0-24a6-4964-92db-0688db6183f2",
      "data": {
        "seq": 3,
        "kind": "verify",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2741,
      "at": "2026-12-11T18:22:47.433Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "fa372fb0-24a6-4964-92db-0688db6183f2",
      "data": {
        "kind": "verify",
        "state": "ok",
        "turns": 10,
        "wallMs": 107300,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.3216834,
        "permissionDenials": 0
      }
    },
    {
      "id": 2742,
      "at": "2026-12-11T18:22:50.835Z",
      "event": "verify.done",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "fa372fb0-24a6-4964-92db-0688db6183f2",
      "data": {
        "allMet": true,
        "verdict": "concerns",
        "statusSet": "failure",
        "diffTruncated": false
      }
    },
    {
      "id": 2743,
      "at": "2026-12-11T18:22:50.835Z",
      "event": "tier.chosen",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "tier": "full-review",
        "reasons": [
          "too-many-lines",
          "required-status-not-green"
        ]
      }
    },
    {
      "id": 2744,
      "at": "2026-12-11T18:22:50.835Z",
      "event": "run.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "to": "waiting",
        "from": "waiting",
        "waitKind": "review"
      }
    },
    {
      "id": 2745,
      "at": "2026-12-11T18:22:50.835Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "to": "in_review",
        "from": "running"
      }
    },
    {
      "id": 2746,
      "at": "2026-12-11T18:22:50.859Z",
      "event": "automerge.report",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "at": "tier",
        "would": false,
        "blockers": [
          "not-approve-merge",
          "too-many-lines",
          "verify-not-pass",
          "coverage-unknown"
        ]
      }
    },
    {
      "id": 2760,
      "at": "2026-12-11T18:24:24.486Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "f31581b5-86bd-455f-a804-5b4ff30176f7",
      "data": {
        "seq": 4,
        "kind": "verify",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2761,
      "at": "2026-12-11T18:24:53.185Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "f31581b5-86bd-455f-a804-5b4ff30176f7",
      "data": {
        "kind": "verify",
        "state": "ok",
        "turns": 7,
        "wallMs": 28700,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.19803079999999995,
        "permissionDenials": 0
      }
    },
    {
      "id": 2762,
      "at": "2026-12-11T18:24:53.940Z",
      "event": "review.agent",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": "f31581b5-86bd-455f-a804-5b4ff30176f7",
      "data": {
        "fix": false,
        "low": 3,
        "high": 0,
        "medium": 0,
        "posted": true,
        "headSha": "f6757649ad533e5a59d58e959ccded0bf63bb226",
        "verdict": "approve"
      }
    },
    {
      "id": 2768,
      "at": "2026-12-11T18:26:00.288Z",
      "event": "review.received",
      "decision": "info",
      "reason": null,
      "actor": "person:662f7c3b-2235-4a4e-80a7-5bb1f4d5f440",
      "runId": "62289129-4b1b-418f-ac59-58ba78c43248",
      "stepId": null,
      "data": {
        "state": "commented",
        "onHead": true,
        "reviewId": 6304155861,
        "commitSha": "f6757649ad533e5a59d58e959ccded0bf63bb226"
      }
    }
  ],
  "lastLogId": 2768
} satisfies ItemStatusResponse

export const GH98 = {
  "kind": "item",
  "item": {
    "key": "GH-98",
    "app": "factory",
    "state": "running",
    "reason": null,
    "title": "Add the @asf/ofs Open Factory Spec v0.1 validator and validate --ofs-only",
    "runState": "running",
    "waitKind": null,
    "tier": null,
    "prNumber": null,
    "prUrl": null,
    "updatedAt": "2026-12-11T18:27:54.290Z",
    "origin": "person",
    "evidence": null,
    "occurrences": 1,
    "wouldAutoMerge": null,
    "autoMergeBlockers": null,
    "isolation": "poc-vm",
    "egress": "open",
    "containment": "in-sandbox",
    "deniedEgress": 0,
    "modelRoute": "seat",
    "meterMode": null,
    "spendUsd": null,
    "reportedUsd": null,
    "budgetUsd": null,
    "calls": null,
    "callCap": null,
    "route": "brief",
    "createdAt": "2026-12-11T18:13:35.450Z",
    "parentKey": null
  },
  "brief": {
    "route": "brief",
    "title": "Add the @asf/ofs Open Factory Spec v0.1 validator and validate --ofs-only",
    "intent": "Add a new standalone package, @asf/ofs. It validates directory trees against Open Factory Spec (OFS) v0.1 and has no side effects. It must follow work packag…",
    "acceptance": [
      "The vendor folder holds the 9 upstream schema files, SPEC.md and LICENSE from commit a2e08ab, plus a CHECKSUMS file. A test recomputes the SHA-256 of every v…",
      "Running Biome over the repository does not lint or format files in the vendor folder."
    ],
    "questions": [
      "Copying the files exactly requires fetching them from the upstream repository at the pinned commit. If the run cannot reach it, should it stop rather than rebuild the files by hand? [Yes: stop and report. Never hand-write the vendored files.]"
    ],
    "version": 1,
    "status": "accepted",
    "sha256": "e04ee1fad27b563f787a5bccbc6e237b464cc4ddf86fbb5d2cd9d26da678847e",
    "acceptable": true,
    "expiresAt": "2026-12-25T18:15:08.478Z"
  },
  "run": {
    "id": "496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
    "state": "running",
    "waitKind": null,
    "reason": null,
    "branch": "factory/GH-98-496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
    "prNumber": null,
    "prUrl": null,
    "tier": null,
    "fixSteps": 0,
    "turns": 0,
    "harnessVersion": "2.1.336",
    "modelId": "claude-opus-5-5",
    "createdAt": "2026-12-11T18:27:43.377Z",
    "elapsedMs": 266893,
    "headSha": null,
    "startFrom": "base",
    "attempts": 0,
    "wouldAutoMerge": null,
    "autoMergeBlockers": null,
    "isolation": "poc-vm",
    "egress": "open",
    "containment": "in-sandbox",
    "deniedEgress": 0
  },
  "step": {
    "kind": "build",
    "seq": 3,
    "state": "running",
    "startedAt": "2026-12-11T18:27:54.306Z",
    "endedAt": null
  },
  "events": [
    {
      "id": 2697,
      "at": "2026-12-11T18:13:35.450Z",
      "event": "item.created",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": null,
      "stepId": null,
      "data": {
        "app": "factory",
        "key": "GH-98",
        "requesterId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2699,
      "at": "2026-12-11T18:13:54.404Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "75e400c9-bd1b-4597-8763-a2993bf4f269",
      "data": {
        "seq": 1,
        "kind": "triage",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2700,
      "at": "2026-12-11T18:15:08.461Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "75e400c9-bd1b-4597-8763-a2993bf4f269",
      "data": {
        "kind": "triage",
        "state": "ok",
        "turns": 2,
        "wallMs": 74062,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.130892,
        "permissionDenials": 0
      }
    },
    {
      "id": 2701,
      "at": "2026-12-11T18:15:08.480Z",
      "event": "brief.drafted",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "route": "brief",
        "briefId": "f6307a18-0f05-4aee-a7bb-a70d595db0fc",
        "version": 1,
        "questions": 1,
        "acceptance": 10
      }
    },
    {
      "id": 2702,
      "at": "2026-12-11T18:15:08.480Z",
      "event": "brief.classified",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "kind": "feature",
        "risk": "medium",
        "floor": "medium",
        "briefId": "f6307a18-0f05-4aee-a7bb-a70d595db0fc",
        "classes": [],
        "version": 1,
        "modelRisk": "medium"
      }
    },
    {
      "id": 2703,
      "at": "2026-12-11T18:15:08.480Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "to": "triaged",
        "from": "created"
      }
    },
    {
      "id": 2707,
      "at": "2026-12-11T18:16:56.477Z",
      "event": "brief.accepted",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "sha256": "e04ee1fad27b563f787a5bccbc6e237b464cc4ddf86fbb5d2cd9d26da678847e",
        "briefId": "f6307a18-0f05-4aee-a7bb-a70d595db0fc",
        "version": 1,
        "acceptorId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2708,
      "at": "2026-12-11T18:16:56.477Z",
      "event": "run.created",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "briefId": "f6307a18-0f05-4aee-a7bb-a70d595db0fc",
        "trigger": "request",
        "sessionPr": null,
        "startFrom": "base"
      }
    },
    {
      "id": 2709,
      "at": "2026-12-11T18:16:56.477Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "to": "queued",
        "from": "triaged"
      }
    },
    {
      "id": 2717,
      "at": "2026-12-11T18:17:15.970Z",
      "event": "run.claimed",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "workerId": "asf-service"
      }
    },
    {
      "id": 2718,
      "at": "2026-12-11T18:17:19.314Z",
      "event": "run.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued",
        "waitKind": null
      }
    },
    {
      "id": 2719,
      "at": "2026-12-11T18:17:19.314Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued"
      }
    },
    {
      "id": 2720,
      "at": "2026-12-11T18:17:19.337Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": "f173a8df-611f-4168-b0de-82c025b66256",
      "data": {
        "seq": 2,
        "kind": "build",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2734,
      "at": "2026-12-11T18:20:30.896Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": "f173a8df-611f-4168-b0de-82c025b66256",
      "data": {
        "kind": "build",
        "state": "ok",
        "turns": 13,
        "wallMs": 191561,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.40230140000000003,
        "permissionDenials": 0
      }
    },
    {
      "id": 2735,
      "at": "2026-12-11T18:20:31.923Z",
      "event": "run.transition",
      "decision": "failed",
      "reason": "harness",
      "actor": "service",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "to": "failed",
        "from": "running",
        "check": "no-change",
        "waitKind": null
      }
    },
    {
      "id": 2736,
      "at": "2026-12-11T18:20:31.923Z",
      "event": "item.transition",
      "decision": "failed",
      "reason": "harness",
      "actor": "service",
      "runId": "debd2c52-7d65-42c6-9fe6-fcc7b13c9e20",
      "stepId": null,
      "data": {
        "to": "failed",
        "from": "running"
      }
    },
    {
      "id": 2770,
      "at": "2026-12-11T18:27:43.377Z",
      "event": "run.created",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": "496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
      "stepId": null,
      "data": {
        "briefId": "f6307a18-0f05-4aee-a7bb-a70d595db0fc",
        "trigger": "retry",
        "sessionPr": null,
        "startFrom": "base"
      }
    },
    {
      "id": 2771,
      "at": "2026-12-11T18:27:43.377Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": "496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
      "stepId": null,
      "data": {
        "to": "queued",
        "from": "failed"
      }
    },
    {
      "id": 2772,
      "at": "2026-12-11T18:27:50.989Z",
      "event": "run.claimed",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
      "stepId": null,
      "data": {
        "workerId": "asf-service"
      }
    },
    {
      "id": 2773,
      "at": "2026-12-11T18:27:54.290Z",
      "event": "run.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued",
        "waitKind": null
      }
    },
    {
      "id": 2774,
      "at": "2026-12-11T18:27:54.290Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued"
      }
    },
    {
      "id": 2775,
      "at": "2026-12-11T18:27:54.306Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "496f5141-fde1-4bfb-8fec-bd5aa445fbdd",
      "stepId": "37b7660a-8fcb-4e91-8cc2-05d4b62301f1",
      "data": {
        "seq": 3,
        "kind": "build",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    }
  ],
  "lastLogId": 2775
} satisfies ItemStatusResponse

export const GH102 = {
  "kind": "item",
  "item": {
    "key": "GH-102",
    "app": "asf-gui",
    "state": "running",
    "reason": null,
    "title": "Console nav v2 part A: new rail order, Agents and Runs screens",
    "runState": "waiting",
    "waitKind": "ci",
    "tier": null,
    "prNumber": 27,
    "prUrl": "https://github.com/rmadrazo97/asf-gui/pull/27",
    "updatedAt": "2026-12-11T18:24:23.302Z",
    "origin": "person",
    "evidence": null,
    "occurrences": 1,
    "wouldAutoMerge": null,
    "autoMergeBlockers": null,
    "isolation": "poc-vm",
    "egress": "open",
    "containment": "in-sandbox",
    "deniedEgress": 0,
    "modelRoute": "seat",
    "meterMode": null,
    "spendUsd": null,
    "reportedUsd": null,
    "budgetUsd": null,
    "calls": null,
    "callCap": null,
    "route": "brief",
    "createdAt": "2026-12-11T18:21:25.512Z",
    "parentKey": null
  },
  "brief": {
    "route": "brief",
    "title": "Console nav v2 part A: new rail order, Agents and Runs screens",
    "intent": "This is part A of console navigation v2. It comes after GH-101. Operators get a clearer side rail, and the old combined 'Runs & agents' view becomes two sepa…",
    "acceptance": [
      "The rail shows exactly Home, Dashboard, Agents, Runs, Machines, Context, Health, Configuration in that order, and a test checks the order.",
      "#dashboard opens the former Metrics view, #metrics opens the same view, and a test covers both hashes."
    ],
    "questions": [],
    "version": 1,
    "status": "accepted",
    "sha256": "480bbdbd8ea49b99bc12f31ce1cc3e52e466ffb6f903b945b74751a1c19388d4",
    "acceptable": true,
    "expiresAt": "2026-12-25T18:24:13.925Z"
  },
  "run": {
    "id": "af90e2df-46a1-425e-b557-ef1528d08941",
    "state": "waiting",
    "waitKind": "ci",
    "reason": null,
    "branch": "factory/GH-102-af90e2df-46a1-425e-b557-ef1528d08941",
    "prNumber": 27,
    "prUrl": "https://github.com/rmadrazo97/asf-gui/pull/27",
    "tier": null,
    "fixSteps": 0,
    "turns": 41,
    "harnessVersion": "2.1.336",
    "modelId": "claude-opus-5-5",
    "createdAt": "2026-12-11T18:24:16.177Z",
    "elapsedMs": 460725,
    "headSha": "bf0cce6584ded4245deb907a1b4dd525f44d3a6b",
    "startFrom": "base",
    "attempts": 0,
    "wouldAutoMerge": null,
    "autoMergeBlockers": null,
    "isolation": "poc-vm",
    "egress": "open",
    "containment": "in-sandbox",
    "deniedEgress": 0
  },
  "step": {
    "kind": "build",
    "seq": 2,
    "state": "ok",
    "startedAt": "2026-12-11T18:24:23.323Z",
    "endedAt": "2026-12-11T18:32:04.053Z"
  },
  "events": [
    {
      "id": 2739,
      "at": "2026-12-11T18:21:25.512Z",
      "event": "item.created",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": null,
      "stepId": null,
      "data": {
        "app": "asf-gui",
        "key": "GH-102",
        "requesterId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2747,
      "at": "2026-12-11T18:23:10.487Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "807d6e92-6d38-4a20-9876-5f5a11ad3060",
      "data": {
        "seq": 1,
        "kind": "triage",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2748,
      "at": "2026-12-11T18:24:13.902Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "807d6e92-6d38-4a20-9876-5f5a11ad3060",
      "data": {
        "kind": "triage",
        "state": "ok",
        "turns": 2,
        "wallMs": 63417,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.0974018,
        "permissionDenials": 0
      }
    },
    {
      "id": 2749,
      "at": "2026-12-11T18:24:13.926Z",
      "event": "brief.drafted",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "route": "brief",
        "briefId": "7c7df1f0-0323-4971-ba85-28994d04f34d",
        "version": 1,
        "questions": 0,
        "acceptance": 8
      }
    },
    {
      "id": 2750,
      "at": "2026-12-11T18:24:13.926Z",
      "event": "brief.classified",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "kind": "feature",
        "risk": "medium",
        "floor": "medium",
        "briefId": "7c7df1f0-0323-4971-ba85-28994d04f34d",
        "classes": [],
        "version": 1,
        "modelRisk": "medium"
      }
    },
    {
      "id": 2751,
      "at": "2026-12-11T18:24:13.926Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "to": "triaged",
        "from": "created"
      }
    },
    {
      "id": 2752,
      "at": "2026-12-11T18:24:16.177Z",
      "event": "brief.accepted",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": null,
      "data": {
        "via": "rule",
        "rule": {
          "index": 0,
          "commit": "e89d48f37caa080845a0efb82595c6c17c0f242f"
        },
        "sha256": "480bbdbd8ea49b99bc12f31ce1cc3e52e466ffb6f903b945b74751a1c19388d4",
        "briefId": "7c7df1f0-0323-4971-ba85-28994d04f34d",
        "version": 1,
        "acceptorId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2753,
      "at": "2026-12-11T18:24:16.177Z",
      "event": "run.created",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": null,
      "data": {
        "briefId": "7c7df1f0-0323-4971-ba85-28994d04f34d",
        "trigger": "request",
        "sessionPr": null,
        "startFrom": "base"
      }
    },
    {
      "id": 2754,
      "at": "2026-12-11T18:24:16.177Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": null,
      "data": {
        "to": "queued",
        "from": "triaged"
      }
    },
    {
      "id": 2755,
      "at": "2026-12-11T18:24:16.207Z",
      "event": "run.claimed",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": null,
      "data": {
        "workerId": "asf-service"
      }
    },
    {
      "id": 2757,
      "at": "2026-12-11T18:24:23.302Z",
      "event": "run.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued",
        "waitKind": null
      }
    },
    {
      "id": 2758,
      "at": "2026-12-11T18:24:23.302Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": null,
      "data": {
        "to": "running",
        "from": "queued"
      }
    },
    {
      "id": 2759,
      "at": "2026-12-11T18:24:23.323Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": "8986b61e-45ac-4cbd-a14e-72893de2cd2e",
      "data": {
        "seq": 2,
        "kind": "build",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2780,
      "at": "2026-12-11T18:32:04.053Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": "8986b61e-45ac-4cbd-a14e-72893de2cd2e",
      "data": {
        "kind": "build",
        "state": "ok",
        "turns": 41,
        "wallMs": 460725,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 2.2819016,
        "permissionDenials": 0
      }
    },
    {
      "id": 2782,
      "at": "2026-12-11T18:32:11.133Z",
      "event": "publish.done",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": "8986b61e-45ac-4cbd-a14e-72893de2cd2e",
      "data": {
        "commit": "bf0cce6584ded4245deb907a1b4dd525f44d3a6b",
        "prNumber": 27,
        "changedPaths": 17
      }
    },
    {
      "id": 2783,
      "at": "2026-12-11T18:32:11.147Z",
      "event": "run.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": "af90e2df-46a1-425e-b557-ef1528d08941",
      "stepId": null,
      "data": {
        "to": "waiting",
        "from": "running",
        "waitKind": "ci"
      }
    }
  ],
  "lastLogId": 2783
} satisfies ItemStatusResponse

export const GH101 = {
  "kind": "item",
  "item": {
    "key": "GH-101",
    "app": "asf-gui",
    "state": "triaged",
    "reason": null,
    "title": "Merge the Work and Needs you screens into a single Home view",
    "runState": null,
    "waitKind": null,
    "tier": null,
    "prNumber": null,
    "prUrl": null,
    "updatedAt": "2026-12-11T18:18:08.771Z",
    "origin": "person",
    "evidence": null,
    "occurrences": 1,
    "wouldAutoMerge": null,
    "autoMergeBlockers": null,
    "isolation": null,
    "egress": null,
    "containment": null,
    "deniedEgress": null,
    "modelRoute": null,
    "meterMode": null,
    "spendUsd": null,
    "reportedUsd": null,
    "budgetUsd": null,
    "calls": null,
    "callCap": null,
    "route": "brief",
    "createdAt": "2026-12-11T18:16:10.836Z",
    "parentKey": null
  },
  "brief": {
    "route": "brief",
    "title": "Merge the Work and Needs you screens into a single Home view",
    "intent": "Merge the Work and Needs you screens into Home, so console users check one screen instead of three overlapping ones. This change depends on GH-92 and reuses …",
    "acceptance": [
      "The rail shows exactly Home, Runs & agents, Metrics, Configuration and Health, in that order. It has no Work, Needs you or Overview entries.",
      "Opening #home, #overview, #inbox, #work or #needs each shows the Home view."
    ],
    "questions": [
      "Should this wait until GH-92 is merged, or can it be built on GH-92's branch? [Wait for GH-92 to merge, then build on main]"
    ],
    "version": 1,
    "status": "draft",
    "sha256": "f5a79e794a75af086fccaf3d5bce4f8de2ca10b85dca2a3a80f4ffd04dba6cfa",
    "acceptable": true,
    "expiresAt": "2026-12-25T18:18:08.770Z"
  },
  "run": null,
  "step": {
    "kind": "triage",
    "seq": 1,
    "state": "ok",
    "startedAt": "2026-12-11T18:17:39.405Z",
    "endedAt": "2026-12-11T18:18:08.751Z"
  },
  "events": [
    {
      "id": 2705,
      "at": "2026-12-11T18:16:10.836Z",
      "event": "item.created",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": null,
      "stepId": null,
      "data": {
        "app": "asf-gui",
        "key": "GH-101",
        "requesterId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2722,
      "at": "2026-12-11T18:17:39.405Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "74b78238-a819-4a2b-b41a-09329667fe4e",
      "data": {
        "seq": 1,
        "kind": "triage",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2723,
      "at": "2026-12-11T18:18:08.751Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "74b78238-a819-4a2b-b41a-09329667fe4e",
      "data": {
        "kind": "triage",
        "state": "ok",
        "turns": 2,
        "wallMs": 29348,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.09917780000000001,
        "permissionDenials": 0
      }
    },
    {
      "id": 2724,
      "at": "2026-12-11T18:18:08.771Z",
      "event": "brief.drafted",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "route": "brief",
        "briefId": "96758944-3c5f-48a7-9cb2-2d8c9cd3f3b4",
        "version": 1,
        "questions": 1,
        "acceptance": 8
      }
    },
    {
      "id": 2725,
      "at": "2026-12-11T18:18:08.771Z",
      "event": "brief.classified",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "kind": "feature",
        "risk": "high",
        "floor": "high",
        "briefId": "96758944-3c5f-48a7-9cb2-2d8c9cd3f3b4",
        "classes": [
          "auth"
        ],
        "version": 1,
        "modelRisk": "medium"
      }
    },
    {
      "id": 2726,
      "at": "2026-12-11T18:18:08.771Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "to": "triaged",
        "from": "created"
      }
    }
  ],
  "lastLogId": 2726
} satisfies ItemStatusResponse

export const GH103 = {
  "kind": "item",
  "item": {
    "key": "GH-103",
    "app": "asf-gui",
    "state": "triaged",
    "reason": null,
    "title": "Add Machines and Context console screens and restyle Health/Config",
    "runState": null,
    "waitKind": null,
    "tier": null,
    "prNumber": null,
    "prUrl": null,
    "updatedAt": "2026-12-11T18:25:49.922Z",
    "origin": "person",
    "evidence": null,
    "occurrences": 1,
    "wouldAutoMerge": null,
    "autoMergeBlockers": null,
    "isolation": null,
    "egress": null,
    "containment": null,
    "deniedEgress": null,
    "modelRoute": null,
    "meterMode": null,
    "spendUsd": null,
    "reportedUsd": null,
    "budgetUsd": null,
    "calls": null,
    "callCap": null,
    "route": "brief",
    "createdAt": "2026-12-11T18:21:28.469Z",
    "parentKey": null
  },
  "brief": {
    "route": "brief",
    "title": "Add Machines and Context console screens and restyle Health/Config",
    "intent": "This is part B of console navigation v2 and follows part A. People running the factory need two new read-only screens in the console.\n\nMachines (#machines) s…",
    "acceptance": [
      "Opening #machines shows one card per slot in a /v1/slots fixture, with its VM, toolchains, login state and live step.",
      "Given a /v1/vm/toolchains fixture where an app declares a toolchain the VM lacks or holds at another version, the Machines screen visibly marks that mismatch…"
    ],
    "questions": [],
    "version": 1,
    "status": "draft",
    "sha256": "ce8370f29e79c9bd91fe99ceff9522375a6a8e866152b1c2b859a8a9e77fe02b",
    "acceptable": true,
    "expiresAt": "2026-12-25T18:25:49.921Z"
  },
  "run": null,
  "step": {
    "kind": "triage",
    "seq": 1,
    "state": "ok",
    "startedAt": "2026-12-11T18:25:16.450Z",
    "endedAt": "2026-12-11T18:25:49.905Z"
  },
  "events": [
    {
      "id": 2740,
      "at": "2026-12-11T18:21:28.469Z",
      "event": "item.created",
      "decision": "ok",
      "reason": null,
      "actor": "person:b3028737-6315-4206-8624-dd7f694d70b3@cli",
      "runId": null,
      "stepId": null,
      "data": {
        "app": "asf-gui",
        "key": "GH-103",
        "requesterId": "b3028737-6315-4206-8624-dd7f694d70b3"
      }
    },
    {
      "id": 2763,
      "at": "2026-12-11T18:25:16.450Z",
      "event": "step.started",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "5513f601-84a4-49da-a527-ca86453022ed",
      "data": {
        "seq": 1,
        "kind": "triage",
        "pack": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf"
      }
    },
    {
      "id": 2764,
      "at": "2026-12-11T18:25:49.905Z",
      "event": "step.ended",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": "5513f601-84a4-49da-a527-ca86453022ed",
      "data": {
        "kind": "triage",
        "state": "ok",
        "turns": 2,
        "wallMs": 33460,
        "exitCode": 0,
        "timedOut": false,
        "errorCode": null,
        "reportedCostUsd": 0.1103058,
        "permissionDenials": 0
      }
    },
    {
      "id": 2765,
      "at": "2026-12-11T18:25:49.922Z",
      "event": "brief.drafted",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "route": "brief",
        "briefId": "a046dc04-6972-4475-861e-955fd853ff2d",
        "version": 1,
        "questions": 0,
        "acceptance": 8
      }
    },
    {
      "id": 2766,
      "at": "2026-12-11T18:25:49.922Z",
      "event": "brief.classified",
      "decision": "info",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "kind": "feature",
        "risk": "high",
        "floor": "high",
        "briefId": "a046dc04-6972-4475-861e-955fd853ff2d",
        "classes": [
          "auth"
        ],
        "version": 1,
        "modelRisk": "high"
      }
    },
    {
      "id": 2767,
      "at": "2026-12-11T18:25:49.922Z",
      "event": "item.transition",
      "decision": "ok",
      "reason": null,
      "actor": "service",
      "runId": null,
      "stepId": null,
      "data": {
        "to": "triaged",
        "from": "created"
      }
    }
  ],
  "lastLogId": 2767
} satisfies ItemStatusResponse
