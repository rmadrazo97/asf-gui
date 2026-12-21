// Pause and resume of the whole factory: the commands, the words after the factory answered, and the shell's notice.
import { createContext } from 'react'

export type FactoryRun = 'pause' | 'resume'

/** The CLI command that does the same. */
export const FACTORY_RUN_COMMAND: Record<FactoryRun, string> = { pause: 'factory pause', resume: 'factory resume' }

/** The line shown after the factory answered; the header and banner follow the next status read. */
export function doneText(action: FactoryRun, paused: boolean): string {
  if (action === 'pause') return 'Factory paused · no new run starts'
  return paused ? 'Resume sent, but the factory still says it is paused: see Factory settings' : 'Resumed · new runs start again'
}

/**
 * Shows the line after a pause or resume in the shell, which outlives the control that sent it (the paused banner goes
 * away with the pause). Without a provider the control shows the line itself.
 */
export const FactoryRunNotice = createContext<((text: string) => void) | null>(null)
