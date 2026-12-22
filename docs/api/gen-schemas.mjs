// Writes docs/api/v1-schemas.json from a built core/packages/api of the factory: see README.md.
import { z } from 'zod';
const { ACTIONS: A1, OPTIONAL_ACTIONS: A2 } = await import(process.argv[2] + '/dist/actions.js');
const ACTIONS = { ...A1, ...A2 };
const commit = process.argv[3] ?? 'unknown';
const ex = await import(process.argv[2] + '/dist/explain.js');
// What each action needs once access.fromGitHub is on (Security & access, "What each role may do"): plain data, not a schema.
const { ACTION_ROLES, GITHUB_ROLES, ROLE_SCOPES } = await import(process.argv[2] + '/dist/roles.js');
// The owner's decisions and the run control on the console door. They change things, so they are listed apart
// from the read-only actions. `runControl` is everything the console server's `/_console/act` forwards: retry, close
// and kill one item, a new request, and pause and resume (server/decide.ts ACT_ACTIONS). Every action is listed with
// the input the console door takes (`consoleInput` where it differs: the proof only the console sends, or whoami's
// `signedInAt`).
// `reviews`: the two review actions only the console server's `/_console/review/submit` sends (server/review-web.ts),
// with the review App's one-use token (spec SA/RV §4.3).
const DECISIONS = ['accept', 'adjust', 'answer', 'cancel'];
const RUN_CONTROL = ['retry', 'close', 'kill', 'request', 'pause', 'resume'];
const REVIEWS = ['approve', 'requestChanges'];
const of = (schema, o = {}) => z.toJSONSchema(schema, { unrepresentable: 'any', ...o });
const [actions, decisions, runControl, reviews] = [{}, {}, {}, {}];
for (const a of Object.values(ACTIONS)) {
  const part = DECISIONS.includes(a.name) ? decisions : RUN_CONTROL.includes(a.name) ? runControl
    : REVIEWS.includes(a.name) ? reviews : a.mutates ? null : actions;
  if (part !== actions && part !== null && !a.doors.includes('console')) throw new Error(`${a.name} is not on the console door`);
  // No path: not on /v1. The chat door's own actions are not for the console.
  if (part === null || !a.path || a.path.startsWith('/v1/chat/')) continue;
  part[a.path] = { action: a.name, input: of(a.consoleInput ?? a.input, { io: 'input' }), output: of(a.output) };
}
if (Object.keys(decisions).length !== DECISIONS.length) throw new Error('a decision is missing');
if (Object.keys(runControl).length !== RUN_CONTROL.length) throw new Error('a run control action is missing');
if (Object.keys(reviews).length !== REVIEWS.length) throw new Error('a review action is missing');
actions['/v1/items/{key}/explain.json'] = { action: 'explain', output: of(ex.ExplainViewSchema) };
const roles = { order: GITHUB_ROLES, scopes: ROLE_SCOPES, actions: ACTION_ROLES };
const $comment = `Generated from @asf/api (core/packages/api) at factory commit ${commit}: \`actions\` holds the input and output JSON Schema of every read-only factory action the console may call, plus explain.json; \`decisions\` those of the owner's four decisions on the console door; \`runControl\` those of retry, close and kill, and of request, pause and resume, on the console door (what /_console/act forwards); \`reviews\` those of approve and requestChanges on the console door (what /_console/review/submit sends); \`roles\` GitHub's five roles in order and the role each action needs once access.fromGitHub is on (ACTION_ROLES). The source of truth for /v1 shapes. Regenerate with docs/api/README.md.`;
process.stdout.write(`${JSON.stringify({ $comment, actions, decisions, runControl, reviews, roles }, null, 1)}\n`);
