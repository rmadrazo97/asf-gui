// Pause and resume of the whole factory: the commands and the words after the factory answered. Pure, so tested.

export type FactoryRun = 'pause' | 'resume'

/** The CLI command that does the same. */
export const FACTORY_RUN_COMMAND: Record<FactoryRun, string> = { pause: 'factory pause', resume: 'factory resume' }

/** The line shown after the factory answered; the header and banner follow the next status read. */
export function doneText(action: FactoryRun, paused: boolean): string {
  if (action === 'pause') return 'Factory paused · no new run starts'
  return paused ? 'Resume sent, but the factory is still paused: the pause is in the control repo' : 'Resumed · new runs start again'
}
