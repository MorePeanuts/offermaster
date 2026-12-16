import type { Activity, Application, Draft, HistoryItem, Profile } from '@offermaster/contracts'

export interface Update {
  id: string
  version: number
  draft: Draft
  label: string
}
export interface CommonProps {
  user: Profile
  apps: Application[]
  save: (draft: Draft, app?: Application, label?: string) => Promise<Application>
  openApp: (app: Application) => void
  editActivity: (app: Application, activity?: Activity, date?: string) => void
  notify: (message: string) => void
}
export type BoardAction = { kind: 'new' } | { kind: 'detail'; id: string }
export interface BoardProps extends CommonProps {
  view: 'board' | 'table'
  setView: (view: 'board' | 'table') => void
  action: BoardAction | null
  remove: (app: Application) => Promise<void>
  clearAction: () => void
  history: (id: string) => Promise<HistoryItem[]>
  batch: (items: Update[]) => Promise<void>
  openImport: () => void
  exportCsv: (apps: Application[]) => void
}
export interface ScheduleProps extends CommonProps {
  view: 'home' | 'calendar'
  newApp: () => void
}
export interface EditorProps extends CommonProps {
  app: Application
  activity?: Activity
  date?: string
  close: () => void
}
