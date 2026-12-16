import { isDeepStrictEqual } from 'node:util'
import { activitySchema, draftSchema, type Activity, type Draft } from '@offermaster/contracts'
import type { Prisma } from './generated/client.js'

type StoredActivity = Prisma.ActivityGetPayload<{}>
type StoredApplication = Prisma.ApplicationGetPayload<{ include: { activities: true } }>

// Never interpret civil dates as midnight in the server's local time zone.
function activityData(activity: Activity, position: number) {
  const { dateOnly, start, end, ...fields } = activity
  const from = new Date(start)
  const to = end ? new Date(end) : null
  return {
    ...fields,
    duration: fields.duration ?? null,
    remindOnOpen: fields.remindOnOpen ?? null,
    position,
    startsOn: dateOnly ? from : null,
    endsOn: dateOnly ? to : null,
    startsAt: dateOnly ? null : from,
    endsAt: dateOnly ? null : to,
  }
}

export function readActivity(row: StoredActivity): Activity {
  const day = (date: Date) => date.toISOString().slice(0, 10)
  const end = row.endsOn ? day(row.endsOn) : row.endsAt?.toISOString()
  return activitySchema.parse({
    ...row,
    dateOnly: !!row.startsOn,
    start: row.startsOn ? day(row.startsOn) : row.startsAt?.toISOString(),
    end,
    duration: row.duration ?? undefined,
    remindOnOpen: row.remindOnOpen ?? undefined,
  })
}

export const includeActivities = { activities: { orderBy: { position: 'asc' } } } as const

export function readDraft(row: StoredApplication): Draft {
  return draftSchema.parse({ ...row, activities: row.activities.map(readActivity) })
}

export function createApplication(ownerId: string, draft: Draft, importId?: string) {
  const { activities, ...fields } = draft
  return {
    ...fields,
    ownerId,
    importId,
    ...(activities.length
      ? { activities: { createMany: { data: activities.map(activityData) } } }
      : {}),
  } satisfies Prisma.ApplicationUncheckedCreateInput
}

export async function syncActivities(
  tx: Prisma.TransactionClient,
  ownerId: string,
  id: string,
  before: Activity[],
  activities: Activity[],
) {
  // Only replace changed rows. The parent version check serializes writers.
  const current = new Map(before.map((item, position) => [item.id, activityData(item, position)]))
  const changes = activities.map(activityData).filter((data) => {
    const row = current.get(data.id)
    if (!row || !isDeepStrictEqual(row, data)) return true
    current.delete(data.id)
    return false
  })
  if (current.size)
    await tx.activity.deleteMany({ where: { ownerId, appId: id, id: { in: [...current.keys()] } } })
  if (changes.length)
    await tx.activity.createMany({ data: changes.map((data) => ({ ...data, ownerId, appId: id })) })
}
