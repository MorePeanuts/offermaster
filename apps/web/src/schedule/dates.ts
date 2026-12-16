import { DateTime } from 'luxon'

export const fieldFormat = "yyyy-MM-dd'T'HH:mm"

/** Keep date-only values on the chosen calendar date, independent of the browser's timezone. */
export function fieldTime(value: string, zone: string): string {
  return DateTime.fromISO(value, { zone }).toFormat(fieldFormat)
}

/** Interpret picker fields in the selected zone, independently of the device timezone. */
export function candidates(value: string, zone: string): DateTime[] {
  const local = DateTime.fromISO(value, { zone })
  // Luxon shifts missing times in a spring DST gap forward. Avoid silently rescheduling.
  if (!local.isValid || local.toFormat(fieldFormat) !== value) return []
  return local.getPossibleOffsets().sort((a, b) => a.toMillis() - b.toMillis())
}

export function monthDays(day: DateTime): DateTime[] {
  const first = day.startOf('month').startOf('week')
  const last = day.endOf('month').endOf('week').startOf('day')
  const days = []
  for (let d = first; d <= last; d = d.plus({ days: 1 })) days.push(d)
  return days
}

export function zoneLabel(zone: string): string {
  const names: Record<string, string> = {
    'Asia/Shanghai': '北京时间',
    'Asia/Hong_Kong': '香港时间',
    'Asia/Tokyo': '东京时间',
    'America/New_York': '纽约时间',
    'America/Los_Angeles': '洛杉矶时间',
    'Europe/London': '伦敦时间',
    'Europe/Paris': '巴黎时间',
    'Asia/Singapore': '新加坡时间',
    'Australia/Sydney': '悉尼时间',
  }
  return names[zone] || zone
}

export function timezoneChoices(current: string): string[] {
  const common = [
    'Asia/Shanghai',
    'Asia/Hong_Kong',
    'Asia/Tokyo',
    'Asia/Singapore',
    'America/New_York',
    'America/Los_Angeles',
    'Europe/London',
    'Europe/Paris',
    'Australia/Sydney',
    'UTC',
  ]
  return [...new Set([...common, current, ...(Intl.supportedValuesOf?.('timeZone') || [])])]
}
