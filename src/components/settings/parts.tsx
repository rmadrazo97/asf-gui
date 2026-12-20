// The parts Factory settings and App settings share: the header (the prompt to copy and the Read-only note), the
// applied-commit strip, the refused-commit banner, a card, a row with its source and the source chips.
import { AlertCircleIcon, CopyIcon, FileIcon, FolderIcon, GitCommitHorizontalIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ConfigResponse } from '../../api.ts'
import { EXTERNAL_REL } from '../../links.ts'
import { repoText, short, type FactoryFile, type Links } from '../../settings.ts'
import { ReadOnlyNote } from '../ReadOnlyNote.tsx'

/** A link out to GitHub, or the same text with no link when the href could not be built. */
export function Out({ href, children, className, title }: { href: string | null; children: ReactNode; className?: string; title?: string }) {
  return href
    ? <a className={className} href={href} target="_blank" rel={EXTERNAL_REL} title={title}>{children}</a>
    : <span className={className} title={title}>{children}</span>
}

/** A commit's short sha, linked to it in the control repo. */
export function Sha({ sha, links }: { sha: string; links: Links }) {
  return <Out className="mono st-sha" href={links.commitHref(sha)} title={sha}>{short(sha)}</Out>
}

/** Where a value is set: a `.factory/` file at the applied commit (a note such as "default" or "not set" beside it). */
export function FileSrc({ file, links, note }: { file: FactoryFile; links: Links; note?: string }) {
  const href = links.file(file)
  const title = links.commit ? `.factory/${file} at ${links.commit}` : `.factory/${file}`
  return <Out className="st-src" href={href} title={title}>
    <FileIcon aria-hidden="true" /><span data-src-file={file}>{file}</span>{note && <i>{note}</i>}
  </Out>
}

/** The `.factory/` folder at the applied commit. */
export function TreeSrc({ links }: { links: Links }) {
  return <Out className="st-src" href={links.tree} title={links.commit ? `.factory/ at ${links.commit}` : '.factory/'}>
    <FolderIcon aria-hidden="true" /><span data-src-file=".factory/">.factory/</span>
  </Out>
}

/** A value that is not set in a file: how it is set instead, or why there is no file. */
export function NoSrc({ children }: { children: ReactNode }) {
  return <span className="st-src none" data-src-none="">{children}</span>
}

/** One setting: its name, the value with a line under it, and where it is set. */
export function Row({ label, children, sub, src, ...rest }: {
  label: string; children: ReactNode; sub?: ReactNode; src: ReactNode; [data: `data-${string}`]: string
}) {
  return <div className="st-row" {...rest}>
    <div className="st-k">{label}</div>
    <div className="st-v">{children}{sub && <div className="st-sub">{sub}</div>}</div>
    <div className="st-s">{src}</div>
  </div>
}

export function SCard({ title, hint, children, ...rest }: { title: string; hint?: ReactNode; children: ReactNode; [data: `data-${string}`]: string }) {
  return <section className="st-card" {...rest}>
    <div className="st-ch"><h2>{title}</h2>{hint && <span className="st-mut">{hint}</span>}</div>
    {children}
  </section>
}

export function Tag({ children, tone }: { children: ReactNode; tone?: 'ok' | 'warn' }) {
  return <span className={`st-tag${tone ? ` ${tone}` : ''}`}>{children}</span>
}

/** "Not reported", with the reason under it, in place of a value the factory did not send. */
export const NotSent = () => <span className="st-none" data-not-reported="">Not reported</span>

/** The prompt to copy: one button; it says when the prompt is copied, and shows the text when the clipboard refuses. */
function CopyPrompt({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    const done = navigator.clipboard?.writeText(text)
    if (!done) { setState('failed'); return }
    done.then(() => {
      setState('copied')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setState('idle'), 1600)
    }, () => setState('failed'))
  }
  return <>
    <button type="button" className="st-ask" onClick={copy} data-copy-prompt="" data-prompt={text}>
      <CopyIcon aria-hidden="true" />{state === 'copied' ? 'Prompt copied' : 'Copy a prompt for your agent'}
    </button>
    <span className="sr-only" role="status">{state === 'copied' ? 'Prompt copied' : ''}</span>
    {state === 'failed' && <div className="st-prompt" data-prompt-text=""><span className="st-mut">Copy it by hand:</span> <code>{text}</code></div>}
  </>
}

/** The screen's header: title, the line under it, the prompt to copy and the Read-only note. */
export function SHead({ title, sub, prompt, config }: { title: string; sub: ReactNode; prompt: string; config: ConfigResponse | null }) {
  const repo = repoText(config?.controlRepo)
  return <div className="st-head">
    <div className="st-title"><h1>{title}</h1><div className="st-mut">{sub}</div></div>
    <div className="st-actions">
      <CopyPrompt text={prompt} />
      <ReadOnlyNote label="Read-only. Edit in code" data-settings-readonly="">
        <b>One way to change a setting:</b> a pull request to <span className="mono">.factory/</span>
        {repo ? <> in <span className="mono">{repo}</span></> : <> in the factory&apos;s control repo</>}. Copy the prompt, paste it into
        your coding agent, then review and merge its pull request on GitHub. The factory applies the new commit when it lands.
      </ReadOnlyNote>
    </div>
  </div>
}

/** The applied commit, and the `.factory/` folder at it. */
export function Applied({ links }: { links: Links }) {
  return <div className="st-applied" data-applied={links.commit ?? ''}>
    <GitCommitHorizontalIcon aria-hidden="true" />
    {links.commit
      ? <><span>Applied <Sha sha={links.commit} links={links} /></span><span className="st-grow" />
        <Out href={links.tree}>.factory/ at {short(links.commit)} ↗</Out></>
      : <span>No configuration applied yet.</span>}
  </div>
}

/** The factory refused a commit to `.factory/`: it still runs on the applied one. Shown only while it reports problems. */
export function Refused({ config, links, problemsHere = true }: { config: ConfigResponse | null; links: Links; problemsHere?: boolean }) {
  const failed = config?.lastFailedCommit
  if (typeof failed !== 'string' || !Array.isArray(config?.problems) || !config.problems.length) return null
  return <div className="st-fail" role="alert" data-refused={failed}>
    <AlertCircleIcon aria-hidden="true" />
    <div><b>The factory refused commit <Sha sha={failed} links={links} /> to <span className="mono">.factory/</span>.</b>{' '}
      {links.commit ? <>It still runs on <Sha sha={links.commit} links={links} />. </> : null}
      {problemsHere ? 'Fix the problem below by pull request; nothing changed until then.'
        : <>Fix it by pull request (the problems are on <a href="#settings">Factory settings</a>); nothing changed until then.</>}</div>
  </div>
}

/** The config read is not there: loading, or it did not answer. */
export function ConfigUnavailable({ why }: { why: 'loading' | 'failed' }) {
  return <section className="st-card"><div className="st-empty" data-read-unavailable="config">
    {why === 'loading' ? 'Reading /v1/config…' : 'Settings unavailable: /v1/config did not answer.'}
  </div></section>
}
