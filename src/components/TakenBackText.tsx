import { cn } from '../lib/utils.ts'
import { itemHash } from '../nav.ts'

/** The factory's sentence about a request that was taken back, word for word; the key in it opens the request that did it. */
export function TakenBackText({ text, by, className }: { text: string; by: string; className?: string }) {
  const at = text.lastIndexOf(by)
  if (at < 0) return text
  return <>{text.slice(0, at)}<a href={itemHash('home', by)} className={cn('text-primary underline underline-offset-4', className)} data-taken-back-by>{by}</a>{text.slice(at + by.length)}</>
}
