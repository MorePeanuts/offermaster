import type { Prisma } from './generated/client.js'
import type { Activity, Application } from '@offermaster/contracts'
import { schedule } from '@offermaster/domain'
import { isDeepStrictEqual } from 'node:util'

function timing({
  kind,
  start,
  end,
  dateOnly,
  timezone,
  reservedAt,
  duration,
  reminders,
  remindOnOpen,
  status,
}: Activity) {
  return {
    kind,
    start: dateOnly ? start : Date.parse(start),
    end: dateOnly || !end ? end : Date.parse(end),
    dateOnly,
    timezone,
    reservedAt,
    duration,
    reminders: [...reminders].sort(),
    remindOnOpen,
    status,
  }
}

export async function syncSchedule(
  db: Prisma.TransactionClient,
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
    await db.reminder.updateMany({
      where: {
        ownerId: owner,
        appId: app.id,
        activityId: { in: [...old.keys()] },
        status: { not: 'cancelled' },
      },
      data: { status: 'cancelled', token: null, isRead: true },
    })
  }
  const now = Date.parse(app.updatedAt)
  const jobs = changed.flatMap((a) =>
    schedule(a, now).map(({ due, expires }) => ({
      ownerId: owner,
      appId: app.id,
      activityId: a.id,
      revision: app.version,
      dueAt: due,
      expiresAt: expires,
      runAt: due,
    })),
  )
  if (jobs.length) await db.reminder.createMany({ data: jobs })
}
