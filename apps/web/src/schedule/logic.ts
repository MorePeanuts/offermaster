import { targetMs } from '@offermaster/domain'
import { DateTime } from 'luxon'
import type { Activity, Application, Draft } from '@offermaster/contracts'

export const kindLabels = {
  event: '固定场次',
  window: '时间窗口',
  deadline: '截止任务',
  followup: '自主跟进',
}
export const statusLabels = { pending: '待处理', done: '已完成', cancelled: '已取消' }

export type Entry = { app: Application; item: Activity }
export function entriesOf(apps: Application[]): Entry[] {
  return apps
    .flatMap((app) => app.activities.map((item) => ({ app, item })))
    .map((entry) => ({ entry, at: targetMs(entry.item) }))
    .sort((a, b) => a.at - b.at)
    .map(({ entry }) => entry)
}

export function replaceActivity(app: Application, item: Activity): Draft {
  const { id, version, createdAt, updatedAt, importId, ...draft } = app
  draft.activities = app.activities.some((a) => item.id === a.id)
    ? app.activities.map((a) => (item.id === a.id ? item : a))
    : [...app.activities, item]
  return draft
}

export function activityText(a: Activity, zone: string): string {
  const date = DateTime.fromMillis(targetMs(a), { zone: a.dateOnly ? a.timezone : zone })
  const suffix =
    a.kind === 'window' && a.duration
      ? ' 最晚开始'
      : a.kind === 'deadline' || a.kind === 'window'
        ? ' 截止'
        : a.kind === 'followup'
          ? ' 跟进'
          : ''
  return date.toFormat(a.dateOnly ? 'M/d' : 'M/d HH:mm') + suffix
}

/** Date-only tasks have no exact deadline. Do not mark them overdue when their morning reminder fires. */
export function section(a: Activity, now: DateTime) {
  if (a.status !== 'pending') return 'history'
  const target = DateTime.fromMillis(targetMs(a), { zone: a.dateOnly ? a.timezone : now.zoneName! })
  const today = now.toISODate()!
  const targetDay = target.toISODate()!
  if (a.dateOnly) {
    if (targetDay < today) return 'late'
  } else {
    if (a.kind === 'event' && a.end && target <= now && Date.parse(a.end) > now.toMillis())
      return 'ongoing'
    if (target < now) return 'late'
  }
  if (
    a.kind === 'window' &&
    (a.dateOnly ? a.start <= today : Date.parse(a.start) <= now.toMillis())
  )
    return 'ongoing'
  if (targetDay === today) return 'today'
  return targetDay <= now.plus({ days: 7 }).toISODate()! ? 'week' : 'later'
}

export function dateSpan(a: Activity, zone: string): [string, string] {
  if (a.dateOnly) return [a.start, a.end || a.start]
  const start = DateTime.fromISO(a.start, { zone }).toISODate()!
  if (!a.end) return [start, start]
  // Midnight is an exclusive end for appointments, but a cutoff on a window.
  const end = DateTime.fromISO(a.end, { zone }).minus({ milliseconds: a.kind === 'event' ? 1 : 0 })
  return [start, end.toISODate()!]
}

/** Parse appointments once per workspace change, rather than re-parsing all timestamps for each row. */
export function conflictChecker(entries: Entry[], zone: string) {
  const events = entries
    .filter(({ item }) => item.status === 'pending' && item.kind === 'event')
    .map(({ app, item }) => ({
      app,
      item,
      span: dateSpan(item, zone),
      start: Date.parse(item.start),
      end: item.end ? Date.parse(item.end) : Infinity,
    }))
    .sort((a, b) => a.start - b.start)
  return (item: Activity, owner: string) => {
    const warnings: string[] = []
    if (item.status !== 'pending' || !['event', 'window'].includes(item.kind)) return warnings
    const same = (e: Entry) => e.item.id === item.id && owner === e.app.id
    const start = Date.parse(item.start)
    const end = item.end ? Date.parse(item.end) : Infinity
    if (item.kind === 'window') {
      if (!item.duration || item.dateOnly) return warnings
      // Find the largest contiguous gap. Overlapping appointments only block their union.
      let freeFrom = start
      const needed = item.duration * 60000
      for (const event of events) {
        if (same(event) || event.item.dateOnly || !event.item.end) continue
        if (Math.min(event.start, end) - freeFrom >= needed) break
        freeFrom = Math.max(freeFrom, event.end)
      }
      if (end - freeFrom < needed) warnings.push('扣除已确定的场次后，可连续作答的时间不足。')
      return warnings
    }
    const [startDay, endDay] = dateSpan(item, zone)
    for (const event of events) {
      const [first, last] = event.span
      if (startDay > last || first > endDay || same(event)) continue
      const label = event.app.company + ' · ' + event.item.title
      if (item.dateOnly || event.item.dateOnly) {
        warnings.push('可能冲突：' + label + '（时间待定）')
        continue
      }
      const from = Math.max(start, event.start)
      const to = Math.min(end, event.end)
      if (to <= from) continue
      warnings.push(
        item.end && event.item.end
          ? '与 ' + label + ' 重叠 ' + Math.ceil((to - from) / 60000) + ' 分钟'
          : '可能冲突：' + label + '（结束时间未知）',
      )
    }
    return warnings
  }
}

export function postpone(item: Activity, now: DateTime): Activity {
  const local = DateTime.fromISO(item.start, { zone: item.timezone })
  const today = now.setZone(item.timezone).startOf('day')
  const next = (local < today ? today.set({ hour: local.hour, minute: local.minute }) : local).plus(
    { days: 1 },
  )
  return { ...item, start: item.dateOnly ? next.toISODate()! : next.toUTC().toISO()! }
}
