import { DateTime } from 'luxon'
import type { Activity } from '@offermaster/contracts'

export function dateMs(value: string, timezone: string) {
  const local = DateTime.fromISO(value, { zone: timezone })
  return (value.length === 10 ? local.set({ hour: 9 }) : local).toMillis()
}

export function targetMs(a: Activity) {
  if (a.reservedAt) return Date.parse(a.reservedAt)
  if (a.kind === 'window' && a.end) return dateMs(a.end, a.timezone) - (a.duration ?? 0) * 60000
  return dateMs(a.start, a.timezone)
}
