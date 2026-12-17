export const stages = ['意向', '已提交', '测评 / 材料', '面试 / 沟通', '录用 / 决策'] as const
export type Stage = (typeof stages)[number]
export const types = ['校招', '社招', '实习', '项目申请', '自定义'] as const
export type JobType = (typeof types)[number]

export const stepStatuses = ['active', 'waiting', 'done', 'passed', 'failed', 'cancelled'] as const
export interface Step {
  id: string
  name: string
  stage: Stage
  status: (typeof stepStatuses)[number]
  primary: boolean
  recordedAt: string
  updatedAt: string
  note: string
}

export interface Activity {
  stepId?: string
  id: string // crypto.randomUUID()
  title: string
  kind: 'event' | 'window' | 'deadline' | 'followup'
  start: string // ISO UTC with Z, or YYYY-MM-DD if dateOnly. For deadline/followup this is due
  end?: string // exclusive for event, required for window, same format
  dateOnly: boolean
  timezone: string // IANA
  reservedAt?: string // Confirmed start inside a timed window, in UTC
  duration?: number // minutes, subtract from window end for latest start if defined
  reminders: number[] // minutes before target, 0 at target
  remindOnOpen?: boolean // window
  status: 'pending' | 'done' | 'cancelled'
  note: string
  url: string
}
export interface Draft {
  company: string // required; can be any title
  role: string
  type: JobType
  plan: string
  stage: Stage
  step: string // display name of the primary step
  steps: Step[]
  status: 'active' | 'paused' | 'closed'
  result: string
  waiting: string
  batch: string
  city: string
  channel: string
  url: string
  notes: string
  tags: string[]
  extra: Record<string, string>
  activities: Activity[]
}
export interface Application extends Draft {
  id: string
  progressAt?: string
  version: number
  createdAt: string
  updatedAt: string
}
export const emptyDraft = (): Draft => ({
  company: '',
  role: '',
  type: '校招',
  plan: '',
  stage: '意向',
  step: '',
  steps: [],
  status: 'active',
  result: '',
  waiting: '',
  batch: '',
  city: '',
  channel: '',
  url: '',
  notes: '',
  tags: [],
  extra: {},
  activities: [],
})
export interface HistoryItem {
  id: string
  version: number
  at: string
  label: string
  snapshot: Draft
}
export interface Profile {
  email: string
  timezone: string
  emailEnabled: boolean
  verified: boolean
}
export interface Notice {
  id: string
  appId: string
  title: string
  at: string
  read: boolean
}
export interface Workspace {
  mailMode: 'preview' | 'external' | 'off'
  user: Profile
  apps: Application[]
  notices: Notice[]
}
