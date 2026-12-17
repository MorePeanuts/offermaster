import { isDeepStrictEqual } from 'node:util'
import {
  activitySchema,
  draftSchema,
  type Step,
  type Activity,
  type Draft,
} from '@offermaster/contracts'
import type { Prisma } from './generated/client.js'

type StoredActivity = Prisma.ActivityGetPayload<{}>
type StoredApplication = Prisma.ApplicationGetPayload<{
  include: { activities: true; steps: true }
}>

// Never interpret civil dates as midnight in the server's local time zone.
function activityData(activity: Activity, position: number) {
  const { dateOnly, start, end, ...fields } = activity
  const from = new Date(start)
  const to = end ? new Date(end) : null
  return {
    ...fields,
    stepId: fields.stepId ?? null,
    reservedAt: fields.reservedAt ? new Date(fields.reservedAt) : null,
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
    stepId: row.stepId ?? undefined,
    dateOnly: !!row.startsOn,
    start: row.startsOn ? day(row.startsOn) : row.startsAt?.toISOString(),
    end,
    reservedAt: row.reservedAt?.toISOString(),
    duration: row.duration ?? undefined,
    remindOnOpen: row.remindOnOpen ?? undefined,
  })
}

function stepData(step: Step, position: number) {
  return {
    ...step,
    position,
    recordedAt: new Date(step.recordedAt),
    updatedAt: new Date(step.updatedAt),
  }
}

// The composite activity FK is deferred until commit so swaps and snapshot restores are atomic.
export async function syncSteps(
  tx: Prisma.TransactionClient,
  ownerId: string,
  appId: string,
  before: Step[],
  steps: Step[],
) {
  if (isDeepStrictEqual(before, steps)) return
  const previous = new Map(before.map(stepData).map((row) => [row.id, row]))
  const rows = steps.map(stepData)
  const current = new Set(steps.map((step) => step.id))
  const removed = before.filter((step) => !current.has(step.id)).map((step) => step.id)
  if (removed.length) await tx.step.deleteMany({ where: { ownerId, appId, id: { in: removed } } })
  // Demote the previous primary before promoting another. Retain stable rows for linked schedules.
  for (const row of rows.toSorted((a, b) => Number(a.primary) - Number(b.primary))) {
    const old = previous.get(row.id)
    if (!old || isDeepStrictEqual(old, row)) continue
    const { id, ...data } = row
    await tx.step.update({ where: { ownerId_appId_id: { ownerId, appId, id } }, data })
  }
  const added = rows.filter((row) => !previous.has(row.id))
  if (added.length)
    await tx.step.createMany({ data: added.map((row) => ({ ...row, ownerId, appId })) })
}

export const includeActivities = {
  steps: { orderBy: { position: 'asc' } },
  activities: { orderBy: { position: 'asc' } },
} as const

export function readDraft(row: StoredApplication): Draft {
  return draftSchema.parse({
    ...row,
    steps: row.steps.map((s) => ({
      ...s,
      recordedAt: s.recordedAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    })),
    activities: row.activities.map(readActivity),
  })
}

export function createApplication(ownerId: string, draft: Draft) {
  const { activities, steps, ...fields } = draft
  return {
    ...fields,
    ownerId,
    ...(steps.length ? { steps: { createMany: { data: steps.map(stepData) } } } : {}),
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
