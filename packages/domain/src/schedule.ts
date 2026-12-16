import { targetMs, dateMs } from './time.js'
import type { Activity } from '@offermaster/contracts'

const minute = 60_000

export function schedule(item: Activity, now: number) {
  const target = targetMs(item)
  const jobs = new Set<number>()
  if (item.status === 'pending' && target >= now) {
    for (const offset of item.reminders) jobs.add(Math.max(now, target - offset * minute))
    if (item.kind === 'window' && item.remindOnOpen) {
      const open = dateMs(item.start, item.timezone)
      if (open >= now) jobs.add(open)
    }
  }
  // A reminder scheduled for the target itself needs a short delivery grace
  // period. Late retries for *advance* warnings must not extend past it.
  return [...jobs]
    .sort((a, b) => a - b)
    .map((due) => ({
      due: new Date(due),
      expires: new Date(target + (due === target ? 5 * minute : 0)),
    }))
}
