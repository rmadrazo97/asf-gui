// Writes docs/api/v1-schemas.json from a built core/packages/api of the factory: see README.md.
import { z } from 'zod';
const { ACTIONS: A1, OPTIONAL_ACTIONS: A2 } = await import(process.argv[2] + '/dist/actions.js');
const ACTIONS = { ...A1, ...A2 };
const commit = process.argv[3] ?? 'unknown';
const ex = await import(process.argv[2] + '/dist/explain.js');
// The owner's decisions on the console door. They change things, so they are listed apart from the read-only
// actions, with the input that door takes (`consoleInput` where it differs: the proof only the console sends).
const DECISIONS = ['accept', 'adjust', 'answer', 'cancel'];
const of = (schema, o = {}) => z.toJSONSchema(schema, { unrepresentable: 'any', ...o });
const [actions, decisions] = [{}, {}];
for (const a of Object.values(ACTIONS)) {
  const decision = DECISIONS.includes(a.name);
  if (decision && !a.doors.includes('console')) throw new Error(`${a.name} is not on the console door`);
  // No path: not on /v1. The chat door's own actions are not for the console.
  if ((a.mutates && !decision) || !a.path || a.path.startsWith('/v1/chat/')) continue;
  (decision ? decisions : actions)[a.path] = { action: a.name, input: of(decision ? (a.consoleInput ?? a.input) : a.input, { io: 'input' }), output: of(a.output) };
}
if (Object.keys(decisions).length !== DECISIONS.length) throw new Error('a decision is missing');
actions['/v1/items/{key}/explain.json'] = { action: 'explain', output: of(ex.ExplainViewSchema) };
const $comment = `Generated from @asf/api (core/packages/api) at factory commit ${commit}: \`actions\` holds the input and output JSON Schema of every read-only factory action the console may call, plus explain.json; \`decisions\` those of the owner's four decisions on the console door. The source of truth for /v1 shapes. Regenerate with docs/api/README.md.`;
process.stdout.write(`${JSON.stringify({ $comment, actions, decisions }, null, 1)}\n`);
