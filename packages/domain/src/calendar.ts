import { targetMs } from './time.js'
import { DateTime } from 'luxon'
import type { Activity, Application, Draft } from '@offermaster/contracts'

export type Entry = { app: Application; item: Activity }
export function entriesOf(apps: Application[]): Entry[] {
  return apps
    .flatMap((app) => app.activities.map((item) => ({ app, item })))
    .map((entry) => ({ entry, at: targetMs(entry.item) }))
    .sort((a, b) => a.at - b.at)
    .map(({ entry }) => entry)
}

export function replaceActivity(app: Application, item: Activity): Draft {
  const { id, version, createdAt, updatedAt, progressAt, ...draft } = app
  draft.activities = app.activities.some((a) => item.id === a.id)
    ? app.activities.map((a) => (item.id === a.id ? item : a))
    : [...app.activities, item]
  return draft
}

/** Date-only tasks have no exact deadline. Do not mark them overdue when their morning reminder fires. */
export function section(a: Activity, now: DateTime) {
  if (a.status !== 'pending') return 'history'
  if (
    a.reservedAt &&
    a.duration &&
    Date.parse(a.reservedAt) <= now.toMillis() &&
    Date.parse(a.reservedAt) + a.duration * 60000 > now.toMillis()
  )
    return 'ongoing'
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
// A confirmed reservation occupies time without changing the official exam window.
export function fixedSession(item: Activity): Activity {
  if (!item.reservedAt || !item.duration) return item
  return {
    ...item,
    kind: 'event',
    start: item.reservedAt,
    end: new Date(Date.parse(item.reservedAt) + item.duration * 60000).toISOString(),
  }
}
type ConflictEntry = { app: Pick<Application, 'id' | 'company'>; item: Activity }
function appointments(entries: ConflictEntry[], zone: string) {
  return entries
    .map(({ app, item }) => ({ app, item: fixedSession(item) }))
    .filter(({ item }) => item.status === 'pending' && item.kind === 'event')
    .map(({ app, item }) => ({
      app,
      item,
      span: dateSpan(item, zone),
      start: Date.parse(item.start),
      end: item.end ? Date.parse(item.end) : Infinity,
    }))
    .sort((a, b) => a.start - b.start)
}

// Scan backwards. Moving the candidate end to an overlapping meeting's start
// also covers nested meetings, without counting the overlaps twice.
function lastSlot(
  events: ReturnType<typeof appointments>,
  item: Activity,
  owner: string,
  now: number,
) {
  if (item.kind !== 'window' || !item.duration || !item.end || item.dateOnly) return
  let end = Date.parse(item.end)
  const duration = item.duration * 60000
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (
      e.item.dateOnly ||
      !e.item.end ||
      e.start >= end ||
      (e.app.id === owner && e.item.id === item.id)
    )
      continue
    if (e.end > end - duration) end = e.start
  }
  const start = end - duration
  return start >= Math.max(Date.parse(item.start), now) ? { start, end } : null
}
export function conflictChecker(entries: ConflictEntry[], zone: string, now = 0) {
  const events = appointments(entries, zone)
  const check = (source: Activity, owner: string) => {
    const item = fixedSession(source)
    const warnings: string[] = []
    if (item.status !== 'pending' || !['event', 'window'].includes(item.kind)) return warnings
    const same = (e: ConflictEntry) => e.item.id === item.id && owner === e.app.id
    const start = Date.parse(item.start)
    const end = item.end ? Date.parse(item.end) : Infinity
    if (item.kind === 'window') {
      if (!item.duration || item.dateOnly) return warnings
      const slot = lastSlot(events, item, owner, now)
      if (!slot) warnings.push('扣除已确定的场次后，可连续作答的时间不足。')
      else if (slot.start < targetMs(item))
        warnings.push(
          '最晚开考时间与其他安排冲突，建议最迟 ' +
            DateTime.fromMillis(slot.start, { zone }).toFormat('M/d HH:mm') +
            ' 开始作答。',
        )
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
  return Object.assign(check, {
    slot: (item: Activity, owner: string, at: number) => lastSlot(events, item, owner, at),
  })
}

export function postpone(item: Activity, now: DateTime): Activity {
  const local = DateTime.fromISO(item.start, { zone: item.timezone })
  const today = now.setZone(item.timezone).startOf('day')
  const next = (local < today ? today.set({ hour: local.hour, minute: local.minute }) : local).plus(
    { days: 1 },
  )
  return { ...item, start: item.dateOnly ? next.toISODate()! : next.toUTC().toISO()! }
}
