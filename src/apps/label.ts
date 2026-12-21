// The app's display name (`appLabel`) where an app is shown to people. The console provides it from /v1/config; with
// none (a component rendered on its own), an app shows its id.
import { createContext, useContext } from 'react'
import type { ConfigResponse } from '../api.ts'
import { appLabel, appRepo } from './model.ts'

export type LabelOf = (appId: string) => string
const asId: LabelOf = id => id
export const AppLabelContext = createContext<LabelOf>(asId)
/** What to show for an app: its display name when /v1/config sets one, else its id. */
export const useAppLabel = (): LabelOf => useContext(AppLabelContext)
/** The labeller for one /v1/config answer. */
export const labelsOf = (config: ConfigResponse | null | undefined): LabelOf => (config ? id => appLabel(id, config) : asId)

/** An app's GitHub repo, "owner/name", from /v1/config; null when the config does not say or is not read. */
export type RepoOf = (appId: string) => string | null
const noRepo: RepoOf = () => null
export const AppRepoContext = createContext<RepoOf>(noRepo)
export const useAppRepo = (): RepoOf => useContext(AppRepoContext)
/** The repo lookup for one /v1/config answer. */
export const reposOf = (config: ConfigResponse | null | undefined): RepoOf => (config ? id => appRepo(id, config) : noRepo)
