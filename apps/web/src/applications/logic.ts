import {
  stages,
  type Activity,
  type Application,
  type Draft,
  type JobType,
  type Stage,
} from '@offermaster/contracts'
import { targetMs } from '@offermaster/domain'
import { DateTime } from 'luxon'

export const statuses = { active: '进行中', paused: '已暂停', closed: '已结束' }
export const results = ['录用入职', '未通过', '主动退出', '项目取消', '其他']
export const waitingChoices = ['待我处理', '等待反馈', '待补时间']

// Every step belongs to a main stage, but it never dictates the next stage.
const templates: Record<JobType, string[][]> = {
  校招: [
    ['收藏', '准备简历'],
    ['网申', '简历筛选'],
    ['笔试', '性格测评'],
    ['群面', '技术一面', '技术二面', 'HR 面'],
    ['谈薪', '签约'],
  ],
  社招: [
    ['猎头沟通'],
    ['内推', '简历筛选'],
    ['在线测评'],
    ['电话沟通', '技术面', '终面'],
    ['谈薪', '背调', '入职准备'],
  ],
  实习: [
    ['准备投递'],
    ['已投递'],
    ['作业', '笔试'],
    ['业务面', '交叉面'],
    ['确认入职', '转正沟通'],
  ],
  项目申请: [['选项目'], ['提交申请'], ['补件', '推荐信'], ['答辩', '面谈'], ['录取决定']],
  自定义: [[], [], [], [], []],
}

export function stepOptions(apps: Application[], draft: Draft) {
  const previous = apps.filter(
    (a) => a.stage === draft.stage && a.type === draft.type && a.plan === draft.plan,
  )
  return [
    ...new Set([
      ...templates[draft.type][stages.indexOf(draft.stage)],
      ...previous.map((a) => a.step).filter(Boolean),
    ]),
  ]
}

export function move(app: Application, stage: Stage): Application {
  return app.stage === stage ? app : { ...app, stage, step: '' }
}

export function followUp(app: Application, day: string, timezone: string): Application {
  const entry: Activity = {
    id: crypto.randomUUID(),
    title: '跟进申请进展',
    kind: 'followup',
    start: day,
    dateOnly: true,
    timezone,
    reminders: [0],
    status: 'pending',
    note: '',
    url: '',
  }
  return { ...app, activities: [...app.activities, entry] }
}

export function closeDraft(draft: Draft, result: string, cancel: Set<string>): Draft {
  return {
    ...draft,
    status: 'closed',
    result,
    activities: draft.activities.map((a) =>
      a.status === 'pending' && cancel.has(a.id) ? { ...a, status: 'cancelled' } : a,
    ),
  }
}

export function upcoming(app: Draft) {
  return app.activities
    .filter((a) => a.status === 'pending')
    .sort((a, b) => targetMs(a) - targetMs(b))
}

export const initialFilter = {
  search: '',
  type: '',
  plan: '',
  stage: '',
  status: 'open',
  waiting: '',
  time: '',
}

export type Filter = typeof initialFilter

export function filterApps(apps: Application[], f: Filter, timezone = 'UTC') {
  const query = f.search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  const now = DateTime.now().setZone(timezone)
  const weekStart = now.startOf('week')
  const weekEnd = weekStart.plus({ weeks: 1 }).toMillis()
  const idleBefore = now.minus({ days: 7 }).toMillis()
  return apps.filter((a) => {
    if (f.status === 'open' ? a.status === 'closed' : f.status && a.status !== f.status)
      return false
    if (f.plan && a.plan !== f.plan) return false
    if (f.type && a.type !== f.type) return false
    if (f.stage && a.stage !== f.stage) return false
    if (f.waiting && a.waiting !== f.waiting) return false
    if (f.time === 'idle' && Date.parse(a.updatedAt) > idleBefore) return false
    if (
      f.time === 'week' &&
      !a.activities.some((item) => {
        if (item.status !== 'pending') return false
        const time = targetMs(item)
        return time >= weekStart.toMillis() && time < weekEnd
      })
    )
      return false
    if (!query.length) return true
    const terms = [
      a.company,
      a.role,
      a.plan,
      a.stage,
      a.step,
      a.waiting,
      a.result,
      a.type,
      a.city,
      a.batch,
      a.channel,
      a.notes,
      ...a.tags,
      ...Object.values(a.extra),
    ]
      .join(' ')
      .toLocaleLowerCase()
    return query.every((term) => terms.includes(term))
  })
}

// An application object is immutable for the lifetime of its server version.
// Avoid parsing every calendar date again on each comparison during sorting.
const nextByVersion = new WeakMap<Application, number>()
function nextTime(app: Application) {
  const cached = nextByVersion.get(app)
  if (cached !== undefined) return cached
  let next = Infinity
  for (const a of app.activities) {
    if (a.status === 'pending') next = Math.min(next, targetMs(a))
  }
  nextByVersion.set(app, next)
  return next
}

export function byUrgency(a: Application, b: Application) {
  return nextTime(a) - nextTime(b) || b.updatedAt.localeCompare(a.updatedAt)
}

export function safeLink(value: string) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

export const fieldLabels: Record<keyof Draft, string> = {
  company: '公司',
  role: '职位',
  type: '类型',
  plan: '计划',
  stage: '阶段',
  step: '环节',
  status: '状态',
  result: '结果',
  waiting: '下一步',
  batch: '批次',
  city: '地点',
  channel: '渠道',
  url: '链接',
  notes: '备注',
  tags: '标签',
  extra: '补充信息',
  activities: '日程',
}
