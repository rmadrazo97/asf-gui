import { z } from 'zod';
const { ACTIONS: A1, OPTIONAL_ACTIONS: A2 } = await import(process.argv[2] + '/dist/actions.js');
const ACTIONS = { ...A1, ...A2 };
const ex = await import(process.argv[2] + '/dist/explain.js');
const out = {};
for (const [k, a] of Object.entries(ACTIONS)) {
  if (a.mutates) continue;
  try { out[a.path ?? k] = { action: a.name, input: z.toJSONSchema(a.input, { unrepresentable: 'any', io: 'input' }), output: z.toJSONSchema(a.output, { unrepresentable: 'any' }) }; }
  catch (e) { out[a.path ?? k] = { action: a.name, error: String(e).slice(0, 200) }; }
}
out['/v1/items/{key}/explain.json'] = { action: 'explain', output: z.toJSONSchema(ex.ExplainViewSchema, { unrepresentable: 'any' }) };
process.stdout.write(JSON.stringify(out, null, 2));
