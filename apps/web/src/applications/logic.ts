import type { Application, Draft } from '@offermaster/contracts'
import { nextAction, targetMs } from '@offermaster/domain'
export { stepOptions, move, followUp, closeDraft, upcoming } from '@offermaster/domain'
import { DateTime } from 'luxon'

export const statuses = { active: '进行中', paused: '已暂停', closed: '已结束' }
export const results = ['录用入职', '未通过', '主动退出', '项目取消', '其他']
const normalized = (value: string) =>
  value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
export function duplicateIds(apps: Application[]) {
  const groups = new Map<string, string[]>()
  for (const app of apps) {
    const key = JSON.stringify([normalized(app.company), normalized(app.role)])
    const group = groups.get(key)
    if (group) group.push(app.id)
    else groups.set(key, [app.id])
  }
  return new Set([...groups.values()].filter((group) => group.length > 1).flat())
}

export function similarApplications(apps: Application[], draft: Draft) {
  const company = normalized(draft.company),
    role = normalized(draft.role),
    plan = normalized(draft.plan)
  if (!company) return []
  return apps.filter(
    (a) =>
      a.status !== 'closed' &&
      normalized(a.company) === company &&
      normalized(a.role) === role &&
      (!plan || !a.plan || normalized(a.plan) === plan),
  )
}

export function identifyingDetails(app: Application, zone: string) {
  return [
    app.city,
    app.batch,
    app.channel,
    app.extra['网申编号'] || app.extra['提交编号'],
    DateTime.fromISO(app.createdAt, { zone }).toFormat('yy/M/d') + ' 创建',
    '#' + app.id.slice(0, 6),
  ]
    .filter(Boolean)
    .join(' · ')
}

export const waitingChoices = ['待我处理', '等待反馈', '待补时间']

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
    if (f.waiting && nextAction(a, now.toMillis()) !== f.waiting) return false
    if (f.time === 'idle' && Date.parse(a.progressAt ?? a.updatedAt) > idleBefore) return false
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
      nextAction(a, now.toMillis()),
      ...a.steps.flatMap((s) => [s.name, s.note]),
      ...a.activities.map((item) => item.title),
      a.id.slice(0, 6),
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
  steps: '环节记录',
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

export function summarize(apps: Application[]) {
  const totals = { sent: 0, exam: 0, interview: 0, offer: 0 }
  for (const app of apps) {
    const stages = new Set([app.stage, ...app.steps.map((s) => s.stage)])
    const offer =
      ['录用入职', '接受 Offer', '拒绝 Offer'].includes(app.result) ||
      app.steps.some((s) => s.stage === '录用 / 决策' && s.name === '确认录用意向')
    if (offer || stages.size > 1 || !stages.has('意向')) totals.sent++
    if (stages.has('测评 / 材料')) totals.exam++
    if (stages.has('面试 / 沟通')) totals.interview++
    if (offer) totals.offer++
  }
  return totals
}
