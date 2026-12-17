import { cn } from '../lib/utils.ts'
import { appHash, ITEM_KEY, itemHash } from '../nav.ts'

/**
 * The factory's sentence about a request that was taken back, word for word; the key in it opens the request that did it,
 * in the app's Inbox when `app` is given. A `by` that is not a key stays plain text.
 */
export function TakenBackText({ text, by, app, className }: { text: string; by: string; app?: string | null; className?: string }) {
  const at = text.lastIndexOf(by)
  if (at < 0 || !ITEM_KEY.test(by)) return text
  const href = app ? appHash(app, 'inbox', by) : itemHash('home', by)
  return <>{text.slice(0, at)}<a href={href} className={cn('text-primary underline underline-offset-4', className)} data-taken-back-by>{by}</a>{text.slice(at + by.length)}</>
}
