// "Attach a design (HTML)" in the New request box (UI-A2, MOCK-1 v22). One .html file, read in the browser, never
// uploaded anywhere but in the request itself. The preview is the person's own file, untrusted all the same: it is
// shown only in `<iframe sandbox="">` (no script, no form, no navigation of the page, an opaque origin) through
// `srcdoc`, with a Content-Security-Policy put before it that lets it load nothing from outside (design.ts `PREVIEW_CSP`), and
// no referrer, and it takes no clicks (a link in it cannot move the frame). A design that breaks a rule (checked here, or refused by the factory) shows the rule instead of a preview.
import { FileIcon, PaperclipIcon, PencilLineIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { useId, useRef } from 'react'
import { DESIGN_MAX_BYTES, kib, previewDoc, type DesignProblem, type PickedDesign } from '../../apps/design.ts'
import './designPicker.css'

export interface DesignState {
  design: PickedDesign
  /** Why it cannot be sent; `fromFactory` when the factory refused the request for it. */
  problem: (DesignProblem & { fromFactory?: boolean }) | null
}

export function DesignPicker({ value, onPick, onRemove, disabled = false }: {
  value: DesignState | null
  onPick: (file: File) => void
  onRemove: () => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const hint = useId()
  if (!value) {
    return (
      <label className="dz" data-design-pick aria-disabled={disabled || undefined}>
        <PaperclipIcon aria-hidden="true" />
        <span className="min-w-0">
          <b>Attach a design (HTML)</b>
          <span id={hint}>Your own mock of what you want: one .html file, up to 32 KiB, no scripts and nothing loaded from outside it.</span>
        </span>
        <input ref={input} type="file" accept=".html,.htm,text/html" disabled={disabled} aria-describedby={hint} data-design-input
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f) }} />
      </label>
    )
  }
  const { design, problem } = value
  return (
    <div className={`dz-att ${problem ? 'dz-bad' : ''}`} data-design-attached={design.name} data-design-state={problem ? problem.rule : 'ok'}>
      <div className="dz-head">
        <FileIcon aria-hidden="true" />
        <b className="mono dz-name" title={design.name}>{design.name}</b>
        <span className="dz-size">{kib(design.bytes)} of {kib(DESIGN_MAX_BYTES).replace('.0 KiB', ' KiB')}</span>
        <button type="button" className="dz-x" aria-label="Remove the design" onClick={onRemove} disabled={disabled} data-design-remove>
          <XIcon aria-hidden="true" />
        </button>
      </div>
      {problem
        ? <div className="dz-err" role="alert" data-design-problem={problem.rule}>
          <TriangleAlertIcon aria-hidden="true" />
          <div>
            <b>{problem.fromFactory ? 'The factory refused the request for this design:' : problem.also?.length ? 'This design would refuse the request, for each of these:' : 'This design would refuse the request:'}</b> {problem.text}{' '}
            <span className="mono dz-code">{problem.rule}</span>
            {problem.also?.length ? <ul className="dz-also" data-design-also>
              {problem.also.map(p => <li key={p.rule}>{p.text} <span className="mono dz-code">{p.rule}</span></li>)}
            </ul> : null}
            <br /><span className="dz-mut">{problem.fromFactory ? 'Nothing was created. ' : ''}Fix the file and attach it again, or remove it to send the text alone.</span>
          </div>
        </div>
        : <div className="dz-pv">
          <div className="dz-pvl"><PencilLineIcon aria-hidden="true" />Your design · preview in a sandbox, nothing in it runs</div>
          <div className="dz-pvf"><iframe sandbox="" srcDoc={previewDoc(design.body)} referrerPolicy="no-referrer" title="Preview of your design" tabIndex={-1} data-design-preview /></div>
        </div>}
    </div>
  )
}
