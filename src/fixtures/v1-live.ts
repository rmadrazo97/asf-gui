// Live /v1 responses captured from the owner's factory on 2026-12-11 (POST /v1/status, /v1/config,
// /v1/needs-you), verbatim except config.session.kitText (trimmed) and needs-you rows (the first of each
// kind). Tests build on these, never on invented shapes; `satisfies` makes the type-check prove the api.ts types match what the factory serves.
import type { ConfigResponse, NeedsYouResponse, StatusResponse } from '../api.ts'

export const LIVE_STATUS = {
  "kind": "factory",
  "health": {
    "postgres": {
      "status": "ok"
    },
    "vm": {
      "status": "ok"
    },
    "harnessPin": {
      "status": "ok",
      "pinned": "2.1.336",
      "found": "2.1.336"
    },
    "config": {
      "status": "ok",
      "appliedCommit": "e89d48f37caa080845a0efb82595c6c17c0f242f",
      "lastFailedCommit": "072657730fd8322e8f6ee07d71066f99139676b5"
    },
    "ciCheck": [
      {
        "status": "ok",
        "app": "asf-gui",
        "failures": []
      },
      {
        "status": "ok",
        "app": "factory",
        "failures": []
      },
      {
        "status": "ok",
        "app": "getrusty",
        "failures": []
      }
    ],
    "extraUsageOffConfirmedAt": "2026-12-04",
    "export": {
      "on": true,
      "backlog": 0,
      "oldestAgeSeconds": null
    },
    "localMode": {
      "mode": "local",
      "route": "seat",
      "protectionsOff": [
        "microvm",
        "egress-proxy",
        "login-separation"
      ]
    }
  },
  "paused": false,
  "pauseReason": null,
  "dailyRuns": {
    "used": 12,
    "cap": 1000
  },
  "liveStep": {
    "key": "GH-100",
    "kind": "verify",
    "startedAt": "2026-12-11T18:38:13.264Z"
  },
  "items": [
    {
      "key": "GH-107",
      "app": "factory",
      "state": "created",
      "reason": null,
      "title": null,
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-11T18:29:58.967Z",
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
      "callCap": null
    },
    {
      "key": "GH-106",
      "app": "asf-gui",
      "state": "created",
      "reason": null,
      "title": null,
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-11T18:29:13.455Z",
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
      "callCap": null
    },
    {
      "key": "GH-105",
      "app": "factory",
      "state": "triaged",
      "reason": null,
      "title": "Record and show why a build step made no change",
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-11T18:38:01.362Z",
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
      "callCap": null
    },
    {
      "key": "GH-104",
      "app": "factory",
      "state": "triaged",
      "reason": null,
      "title": "Stop verify turn or time limits from failing runs with a finished PR",
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-11T18:33:11.197Z",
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
      "callCap": null
    },
    {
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
      "callCap": null
    },
    {
      "key": "GH-102",
      "app": "asf-gui",
      "state": "in_review",
      "reason": null,
      "title": "Console nav v2 part A: new rail order, Agents and Runs screens",
      "runState": "waiting",
      "waitKind": "review",
      "tier": "full-review",
      "prNumber": 27,
      "prUrl": "https://github.com/rmadrazo97/asf-gui/pull/27",
      "updatedAt": "2026-12-11T18:36:03.889Z",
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
      "callCap": null
    },
    {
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
      "callCap": null
    },
    {
      "key": "GH-100",
      "app": "asf-gui",
      "state": "running",
      "reason": null,
      "title": "Replace the rail footer with a compact block of version links",
      "runState": "waiting",
      "waitKind": "ci",
      "tier": null,
      "prNumber": 25,
      "prUrl": "https://github.com/rmadrazo97/asf-gui/pull/25",
      "updatedAt": "2026-12-11T18:33:23.140Z",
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
      "callCap": null
    },
    {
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
      "callCap": null
    },
    {
      "key": "ASF-8",
      "app": "getrusty",
      "state": "in_review",
      "reason": null,
      "title": "Windows setup.exe for Patina and Rusty Shot",
      "runState": "waiting",
      "waitKind": "review",
      "tier": "full-review",
      "prNumber": 64,
      "prUrl": "https://github.com/rmadrazo97/getrusty/pull/64",
      "updatedAt": "2026-12-10T21:20:54.889Z",
      "origin": "person",
      "evidence": null,
      "occurrences": 1,
      "wouldAutoMerge": false,
      "autoMergeBlockers": [
        "not-approve-merge",
        "too-many-lines",
        "verify-not-pass"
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
      "callCap": null
    },
    {
      "key": "ASF-6",
      "app": "getrusty",
      "state": "in_review",
      "reason": null,
      "title": "Branded macOS dmg for Patina and Rusty Shot",
      "runState": "waiting",
      "waitKind": "review",
      "tier": "full-review",
      "prNumber": 65,
      "prUrl": "https://github.com/rmadrazo97/getrusty/pull/65",
      "updatedAt": "2026-12-10T22:01:01.855Z",
      "origin": "person",
      "evidence": null,
      "occurrences": 1,
      "wouldAutoMerge": false,
      "autoMergeBlockers": [
        "not-approve-merge",
        "too-many-lines",
        "verify-not-pass",
        "dependency-manifest"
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
      "callCap": null
    },
    {
      "key": "GH-31",
      "app": "asf-gui",
      "state": "triaged",
      "reason": null,
      "title": "Add opt-in owner-only remote console access via Cloudflare Tunnel and Access",
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-06T11:00:25.863Z",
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
      "callCap": null
    },
    {
      "key": "GH-27",
      "app": "asf-gui",
      "state": "triaged",
      "reason": null,
      "title": "Apply the console follow-ups from the PR #9 review",
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-04T19:37:11.542Z",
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
      "callCap": null
    },
    {
      "key": "GH-26",
      "app": "getrusty",
      "state": "triaged",
      "reason": null,
      "title": "Fix review findings on the Maccy alternative v0.1.0",
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-04T19:00:26.406Z",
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
      "callCap": null
    },
    {
      "key": "GH-25",
      "app": "asf-gui",
      "state": "triaged",
      "reason": null,
      "title": "Apply PR #6 review follow-ups to console header, port scan and proxy",
      "runState": null,
      "waitKind": null,
      "tier": null,
      "prNumber": null,
      "prUrl": null,
      "updatedAt": "2026-12-04T18:19:19.618Z",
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
      "callCap": null
    }
  ],
  "autoMerge": {
    "mode": "agent-reviewed",
    "apps": [
      {
        "app": "asf-gui",
        "reviews": "required"
      },
      {
        "app": "factory",
        "reviews": "required"
      },
      {
        "app": "getrusty",
        "reviews": "optional"
      }
    ]
  },
  "reviewAgent": {
    "kit": "ok"
  },
  "appTrackers": [
    {
      "app": "getrusty",
      "repo": {
        "owner": "rmadrazo97",
        "name": "getrusty"
      },
      "label": "factory",
      "state": "ok"
    }
  ]
} satisfies StatusResponse

export const LIVE_CONFIG = {
  "controlRepo": {
    "owner": "rmadrazo97",
    "name": "asf-gui"
  },
  "owner": {
    "login": "rmadrazo97",
    "id": 26771067
  },
  "appliedCommit": "e89d48f37caa080845a0efb82595c6c17c0f242f",
  "lastFailedCommit": "072657730fd8322e8f6ee07d71066f99139676b5",
  "problems": [],
  "apps": [
    {
      "name": "asf-gui",
      "repo": {
        "owner": "rmadrazo97",
        "name": "asf-gui"
      },
      "url": "https://github.com/rmadrazo97/asf-gui",
      "triggers": [
        "request"
      ]
    },
    {
      "name": "factory",
      "repo": {
        "owner": "rmadrazo97",
        "name": "agentic-software-factory"
      },
      "url": "https://github.com/rmadrazo97/agentic-software-factory",
      "triggers": [
        "request"
      ]
    },
    {
      "name": "getrusty",
      "repo": {
        "owner": "rmadrazo97",
        "name": "getrusty"
      },
      "url": "https://github.com/rmadrazo97/getrusty",
      "triggers": [
        "request"
      ]
    }
  ],
  "runner": {
    "harnessType": "claude-code",
    "harnessVersion": "2.1.336",
    "modelTier": "tier/coding-mid",
    "modelId": "claude-opus-5-5",
    "maxTurns": 200,
    "timeoutMinutes": 180
  },
  "lanes": {
    "development": {
      "maxOpenPRs": 10
    },
    "attended": {
      "maxOpenPRs": 2
    }
  },
  "dailyRunCap": 1000,
  "paused": false,
  "session": {
    "kitText": "# Factory sessi… (trimmed)",
    "mcpUrl": "http://127.0.0.1:7462/session"
  },
  "pack": {
    "ref": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf",
    "commit": "f7ba99e5979bb2761c8c8e6e8b562a1daf1557cf",
    "contentHash": "sha256:63a1460648e5f903ecdfec49750c2e05f2c405ddcfba7f6518011453391e3695"
  },
  "oauth": {
    "issuer": "https://github.com/login/oauth"
  },
  "budget": null,
  "sandbox": null
} satisfies ConfigResponse

export const LIVE_NEEDS = {
  "rows": [
    {
      "kind": "brief",
      "id": "brief:GH-25:1",
      "key": "GH-25",
      "app": "asf-gui",
      "title": "Apply PR #6 review follow-ups to console header, port scan and proxy",
      "route": "brief",
      "acceptable": true,
      "version": 1,
      "acceptanceCount": 6,
      "questionCount": 1,
      "expiresAt": "2026-12-18T18:19:19.617Z"
    },
    {
      "kind": "run-pr",
      "id": "run-pr:e8d97272-8c7d-405a-972f-40b9ec1a6ac3:full-review",
      "key": "ASF-6",
      "app": "getrusty",
      "runId": "e8d97272-8c7d-405a-972f-40b9ec1a6ac3",
      "title": "Branded macOS dmg for Patina and Rusty Shot",
      "prNumber": 65,
      "prUrl": "https://github.com/rmadrazo97/getrusty/pull/65",
      "tier": "full-review",
      "tierReasons": [
        "too-many-lines",
        "required-status-not-green",
        "never-auto-merge-path"
      ],
      "state": "waiting",
      "waitKind": "review"
    },
    {
      "kind": "failed-run",
      "id": "failed-run:8b55da52-15ba-42f9-9dba-02cad052a8a5",
      "key": "GH-95",
      "app": "asf-gui",
      "runId": "8b55da52-15ba-42f9-9dba-02cad052a8a5",
      "title": "Add a read-only Backlog tab listing queued, live and finished work items",
      "reason": "harness",
      "branch": null,
      "branchUrl": null,
      "prNumber": null,
      "prUrl": null
    },
    {
      "kind": "failed-triage",
      "id": "failed-triage:GETRUSTY-54",
      "key": "GETRUSTY-54",
      "app": "getrusty",
      "reason": "harness"
    },
    {
      "kind": "session-pr",
      "id": "session-pr:asf-gui:26",
      "app": "asf-gui",
      "key": null,
      "prNumber": 26,
      "prUrl": "https://github.com/rmadrazo97/asf-gui/pull/26",
      "branch": "docs/api-schemas",
      "title": "Docs: the factory's real /v1 shapes, vendored; agents never guess",
      "states": [
        "in_review"
      ],
      "sharedFiles": [
        {
          "path": "AGENTS.md",
          "prNumbers": [
            23,
            27
          ]
        }
      ],
      "slot": {
        "ahead": 0,
        "max": 2
      }
    },
    {
      "kind": "session-branch",
      "id": "session-branch:factory:claude/ofs-migration-spec-1796986992",
      "app": "factory",
      "key": null,
      "branch": "claude/ofs-migration-spec-1796986992",
      "branchUrl": "https://github.com/rmadrazo97/agentic-software-factory/tree/claude/ofs-migration-spec-1796986992"
    }
  ],
  "briefsTotal": 8,
  "openSessionPrs": 1,
  "sessionLane": [
    {
      "app": "asf-gui",
      "max": 2,
      "held": 1,
      "waiting": 0
    },
    {
      "app": "factory",
      "max": 2,
      "held": 0,
      "waiting": 0
    },
    {
      "app": "getrusty",
      "max": 2,
      "held": 0,
      "waiting": 0
    }
  ],
  "forgeUnavailable": false,
  "raisedTotal": 0,
  "raisedUnverified": 0,
  "raisedPending": 0,
  "raisedPrivate": 0
} satisfies NeedsYouResponse
