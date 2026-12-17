import { DateTime } from 'luxon'
import type { Activity } from '@offermaster/contracts'
import { candidates, fieldFormat, fieldTime } from './dates'

type Kind = Activity['kind']
export const defaultReminders: Record<Kind, number[]> = {
  event: [1440, 60, 10],
  deadline: [1440, 120],
  window: [1440, 120],
  followup: [0],
}

export interface FormState extends Omit<Activity, 'duration' | 'end'> {
  end: string
  duration: string
  startOffset?: number
  endOffset?: number
}

export function formValues(zone: string, item?: Activity, date?: string): FormState {
  const next = DateTime.now().setZone(zone).startOf('hour').plus({ hours: 1 })
  const start = !date || date === next.toISODate() ? next.toFormat(fieldFormat) : date + 'T09:00'
  if (!item)
    return {
      id: crypto.randomUUID(),
      kind: 'event',
      title: '',
      status: 'pending',
      note: '',
      url: '',
      timezone: zone,
      dateOnly: false,
      start,
      end: '',
      remindOnOpen: true,
      duration: '',
      reminders: defaultReminders.event,
    }
  const input = (v?: string) => (!v || item.dateOnly ? v || '' : fieldTime(v, item.timezone))
  const offset = (v?: string) =>
    !v || item.dateOnly ? undefined : DateTime.fromISO(v, { zone: item.timezone }).offset
  return {
    ...item,
    start: input(item.start),
    end: input(item.end),
    duration: item.duration?.toString() || '',
    startOffset: offset(item.start),
    endOffset: offset(item.end),
  }
}

export function buildActivity(form: FormState): Activity {
  const { start, end, startOffset, endOffset, duration, ...fields } = form
  const { kind, dateOnly, timezone } = fields
  const readTime = (value: string, offset?: number) => {
    if (dateOnly) {
      const day = DateTime.fromISO(value, { zone: timezone })
      if (!day.isValid || value !== day.toISODate()) throw new Error('请填写有效日期')
      return value
    }
    const options = candidates(value, timezone)
    if (!options.length) throw new Error('请填写所选时区内有效的日期及时间')
    const chosen = options.length === 1 ? options[0] : options.find((c) => c.offset === offset)
    if (!chosen) throw new Error('夏令时切换导致这一时间出现两次，请选择对应的 UTC 偏移')
    return chosen.toUTC().toISO()!
  }
  const result: Activity = {
    ...fields,
    title: fields.title.trim(),
    url: fields.url.trim(),
    start: readTime(start, startOffset),
  }
  if (kind === 'window' || (kind === 'event' && !dateOnly && end)) {
    if (!end) throw new Error('请填写窗口截止时间')
    result.end = readTime(end, endOffset)
    const minutes = (Date.parse(result.end) - Date.parse(result.start)) / 60000
    if (minutes <= 0) throw new Error('结束时间需要晚于开始时间')
    if (kind === 'window' && !dateOnly && duration) {
      const length = Number(duration)
      if (!Number.isInteger(length) || length < 1 || length > 10080)
        throw new Error('作答时长应为 1 到 10080 的整数')
      if (length > minutes) throw new Error('作答时长超过了整个开放窗口')
      result.duration = length
    }
  }
  if (kind !== 'window') delete result.remindOnOpen
  if (
    result.reservedAt &&
    (!result.duration ||
      !result.end ||
      Date.parse(result.reservedAt) < Date.parse(result.start) ||
      Date.parse(result.reservedAt) + result.duration * 60000 > Date.parse(result.end))
  )
    throw new Error('调整窗口前请先解除原作答预留')
  return result
}

export function offsetLabel(n: number) {
  if (!n) return '准时'
  if (n % 1440 === 0) return n / 1440 + ' 天前'
  return n % 60 === 0 ? n / 60 + ' 小时前' : n + ' 分钟前'
}
