// The exact CLI commands the console shows instead of acting. The console never runs them:
// the owner copies them into their own terminal. Kept in one place so a format change is one edit.

/** Quotes a text for a POSIX shell: wrapped in single quotes, each ' written as '\''. */
export function shellQuote(text: string): string {
  return `'${text.split("'").join("'\\''")}'`
}

export function acceptCommand(key: string): string {
  return `factory accept ${key}`
}

export function answerCommand(key: string, n: number, text: string): string {
  return `factory answer ${key} ${n} ${shellQuote(text)}`
}
