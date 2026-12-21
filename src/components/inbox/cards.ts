// Pure rules behind the pane's action cards: the decision panel's inputs from the item's read, the command for a
// decision, and which rows get a card.
import type { ItemStatusResponse } from '../../api.ts'
import { acceptCommand, adjustNoteCommand, CMD_KEY, cancelCommand, statusCommand } from '../../commands.ts'
import type { Item, Need } from '../../data.ts'
import type { RepoOf } from '../../apps/label.ts'
import { orderNeeds, runQuestions, waitOf } from '../../inbox.ts'
import type { ItemDetail } from '../../live.ts'
import { itemRepo, type DecideAct } from '../../viewer.ts'

const s = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)

/** The command for a decision, from the key only. */
export function decideCommand(action: DecideAct, key: string): string {
  if (!CMD_KEY.test(key)) return statusCommand(key)
  switch (action) {
    case 'accept': return acceptCommand(key)
    case 'answer': return `factory answer ${key}`
    case 'adjust': return adjustNoteCommand(key)
    case 'cancel': return cancelCommand(key)
  }
}

/** The plan and questions from the open item's read, as DecisionPanel takes them. */
export function decision(data: ItemStatusResponse) {
  const run = data.run ?? null
  const brief = data.brief ?? null
  const state = s(data.item?.state)
  const wait = waitOf({ state: state ?? '', wait: s(run?.waitKind), pr: null, run: s(run?.state) }, brief)
  return {
    run, brief, state, wait, asked: wait === 'answer' ? runQuestions(run) : [],
    adjustShown: state === 'triaged' && brief?.status === 'draft',
    title: s(brief?.title) ?? s(data.item?.title) ?? '',
  }
}

/**
 * The rows the pane's cards are for: the request's needs-you rows; with none, when its own read says it waits on your
 * accept or answer (a needs-you row not listed yet), a brief or question card for it, with the request's own title.
 */
export function cardNeeds(item: Item, needs: readonly Need[], detail: ItemDetail): readonly Need[] {
  if (needs.length || detail.state !== 'ok' || !CMD_KEY.test(item.key)) return needs
  const { wait } = decision(detail.data)
  if (wait !== 'accept' && wait !== 'answer') return needs
  const title = s(detail.data.brief?.title) ?? (item.title && item.title !== '(no title)' ? item.title : null)
  return [{ kind: wait === 'accept' ? 'brief' : 'question', key: item.key, text: '', cmd: decideCommand(wait, item.key), sev: 'warn', title, app: item.app }]
}

/** The needs-you rows that get a card, in the order the list shows them (a budget line gets none). */
export const cardOrder = (needs: readonly Need[]): Need[] => orderNeeds(needs).filter(n => n.kind !== 'budget')

/**
 * The repo every action on these cards is checked against: the item's own app repo. The pane's decidesHere reads the
 * same one, so the pane never drops its read-only copies while a card refuses, or the reverse.
 */
export const cardsRepo = (needs: readonly Need[], item: Pick<Item, 'app'> | null, repoOf: RepoOf): string | null =>
  itemRepo(cardOrder(needs), item, repoOf)
