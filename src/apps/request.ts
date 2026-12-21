// The New request dialog's texts to copy. Signed in on this computer, the dialog can also send the request itself
// (src/components/shell/NewRequestDialog.tsx); everyone else pastes one of these into their coding agent, terminal or
// MCP client. Pure, so what is shown is what is tested.

export type RequestWay = 'agent' | 'cli' | 'mcp'
export const REQUEST_WAYS: [RequestWay, string][] = [['agent', 'Coding agent'], ['cli', 'CLI'], ['mcp', 'MCP']]

/** Three general examples; the factory sends no examples per app. Each fills the text box. */
export const REQUEST_EXAMPLES = [
  'Add a short help text under the sign-in form',
  'Fix the date shown in the wrong time zone',
  'Change the main button label to "Get started"',
] as const

/** The steps every request goes through, as the dialog's strip shows them. */
export const REQUEST_STEPS = ['Triage', 'You accept', 'It runs', 'You merge'] as const

/** A text inside shell double quotes: backslash, double quote, dollar and backtick are escaped. */
export const shellQuote = (text: string): string => `"${text.replace(/[\\"$`]/g, c => `\\${c}`)}"`

/** The text to copy for one way of asking; an empty text shows as "…" until the person types. */
export function requestText(way: RequestWay, app: string, text: string): string {
  const t = text.trim() || '…'
  if (way === 'cli') return `factory request --app ${app} ${shellQuote(t)}`
  if (way === 'mcp') return `request ${JSON.stringify({ app, text: t })}`
  return `Request this in my factory, app ${app}:\n${t}`
}
