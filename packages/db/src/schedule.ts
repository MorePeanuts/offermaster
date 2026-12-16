import { targetMs, dateMs } from '@offermaster/domain'
import { isDeepStrictEqual } from 'node:util'
import type { PoolClient } from 'pg'
import type { Activity, Application } from '@offermaster/contracts'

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

function timing({
  kind,
  start,
  end,
  dateOnly,
  timezone,
  duration,
  reminders,
  remindOnOpen,
  status,
}: Activity) {
  return {
    kind,
    start,
    end,
    dateOnly,
    timezone,
    duration,
    reminders: [...reminders].sort(),
    remindOnOpen,
    status,
  }
}

export async function syncSchedule(
  db: PoolClient,
  owner: string,
  app: Application,
  previous: Activity[],
) {
  const old = new Map(previous.map((a) => [a.id, a]))
  const changed = app.activities.filter((a) => {
    const before = old.get(a.id)
    if (!before) return true
    if (!isDeepStrictEqual(timing(a), timing(before))) return true
    old.delete(a.id)
    return false
  })

  // Unrelated edits preserve reminders, including already delivered offsets.
  if (old.size) {
    await db.query(
      `UPDATE reminders SET status='cancelled', token=NULL, is_read=true
       WHERE owner_id=$1 AND app_id=$2 AND activity_id=ANY($3::uuid[])`,
      [owner, app.id, [...old.keys()]],
    )
  }
  const now = Date.parse(app.updatedAt)
  const jobs = changed.flatMap((a) => schedule(a, now).map((j) => ({ ...j, id: a.id })))
  if (jobs.length) {
    await db.query(
      `INSERT INTO reminders(owner_id,app_id,activity_id,revision,due_at,expires_at,run_at)
       SELECT $1,$2,id,$3,due,expires,due
       FROM jsonb_to_recordset($4::jsonb) AS j(id uuid,due timestamptz,expires timestamptz)`,
      [owner, app.id, app.version, JSON.stringify(jobs)],
    )
  }
}
