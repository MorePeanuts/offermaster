import type { Activity, Application, Draft, Profile } from '@offermaster/contracts'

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
  editActivity: (
    app: Application,
    activity?: Activity,
    date?: string,
    suggestedKind?: Activity['kind'],
  ) => void
  notify: (message: string) => void
}
export type BoardAction = { kind: 'new' } | { kind: 'detail'; id: string }
export interface BoardProps extends CommonProps {
  view: 'board' | 'table' | 'list'
  setView: (view: 'board' | 'table' | 'list') => void
  action: BoardAction | null
  remove: (app: Application) => Promise<void>
  clearAction: () => void
  batch: (items: Update[]) => Promise<void>
}
export interface ScheduleProps extends CommonProps {
  view: 'home' | 'calendar'
  newApp: () => void
}
export interface EditorProps extends CommonProps {
  app: Application
  activity?: Activity
  date?: string
  suggestedKind?: Activity['kind']
  close: () => void
}
