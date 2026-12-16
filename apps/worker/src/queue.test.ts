import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { emptyDraft, type Activity } from '@offermaster/contracts'
import { setupTestDb } from '@offermaster/db/testing'
import { createApplication } from '@offermaster/db'
import { mailMode } from '@offermaster/integrations'
import { openReminderQueue } from '@offermaster/integrations/queue'
import { deliverOne } from './delivery.js'
import { publishDue } from './outbox.js'

const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)('PostgreSQL outbox → pg-boss → reminder delivery', () => {
  it('never reschedules an expired SMTP attempt after a second worker completes its lease', async () => {
    const { db, cleanup } = await setupTestDb(url!)
    try {
      const received: string[] = []
      const relay = async (to: string) => {
        received.push(to)
      }
      const owner = await db.user.create({
        data: {
          email: 'lease@example.test',
          passwordHash: 'unused',
          verifiedFor: mailMode(relay),
          emailEnabled: true,
        },
      })
      const expiresAt = new Date(Date.now() + 3600000)
      const event = {
        id: randomUUID(),
        title: '线上面试',
        kind: 'event',
        status: 'pending',
        dateOnly: false,
        start: expiresAt.toISOString(),
        timezone: 'Asia/Shanghai',
        note: '',
        url: '',
        reminders: [60],
      } satisfies Activity
      const app = await db.application.create({
        data: createApplication(owner.id, {
          ...emptyDraft(),
          company: '投递测试',
          activities: [event],
        }),
      })
      const dueAt = new Date(Date.now() - 10000)
      const { id } = await db.reminder.create({
        data: {
          ownerId: owner.id,
          appId: app.id,
          activityId: event.id,
          revision: 1,
          dueAt,
          runAt: dueAt,
          expiresAt,
        },
      })
      const stalled = async () => {
        // Let another consumer reclaim the business lease while this call is
        // in flight. Its late error must not overwrite the new owner's result.
        await db.reminder.update({ where: { id }, data: { runAt: dueAt } })
        await deliverOne(db, relay, id)
        throw new Error('First relay timed out')
      }
      await deliverOne(db, stalled, id)
      expect(received).toEqual([owner.email])
      expect(await db.reminder.findUnique({ where: { id } })).toMatchObject({
        status: 'sent',
        attempts: 2,
        token: null,
        noticeAt: expect.any(Date),
      })
    } finally {
      await cleanup()
    }
  })

  it('deduplicates repeated scans and rechecks the exact reminder after enqueue', async () => {
    const { db, schema, cleanup } = await setupTestDb(url!)
    try {
      // Queue tables are created in the suite's isolated schema alongside
      // reminders. Never share jobs or maintenance with a deployed worker.
      const queue = await openReminderQueue(url!, schema)
      try {
        const owner = await db.user.create({
          data: { email: 'queue@example.test', passwordHash: 'unused' },
        })
        const now = Date.now()
        const later = new Date(now + 3_600_000)
        const events = ['已取消', '补测', '尚未到期'].map((title): Activity => ({
          id: randomUUID(),
          title,
          kind: 'event',
          status: 'pending',
          dateOnly: false,
          start: later.toISOString(),
          timezone: 'Asia/Shanghai',
          note: '',
          url: '',
          reminders: [60],
        }))
        const draft = {
          ...emptyDraft(),
          company: '队列测试',
          activities: events.map((event) => ({ ...event })),
        }
        const app = await db.application.create({
          data: createApplication(owner.id, draft),
        })
        const rows = events.map((event, i) => {
          const time = i === 2 ? later : new Date(now - 10000)
          return {
            id: randomUUID(),
            ownerId: owner.id,
            appId: app.id,
            activityId: event.id,
            revision: 1,
            dueAt: time,
            runAt: time,
            expiresAt: later,
          }
        })
        await db.reminder.createMany({ data: rows })
        await Promise.all([publishDue(db, queue), publishDue(db, queue)])
        const cancelled = rows[0].id
        const valid = rows[1].id
        // Inspect the durable queue before starting consumers, not just the
        // deduplicated business effects. No message contains user content.
        const jobs = await db.$queryRaw<{ data: { reminderId: string } }[]>`
          SELECT data FROM job WHERE name='reminder-delivery'
        `
        expect(jobs).toHaveLength(2)
        expect(jobs).toEqual(
          expect.arrayContaining([
            { data: { reminderId: cancelled } },
            { data: { reminderId: valid } },
          ]),
        )
        await db.reminder.update({ where: { id: cancelled }, data: { status: 'cancelled' } })

        const results: Record<string, boolean> = {}
        const seen: string[] = []
        await queue.consume(async (id) => {
          seen.push(id)
          results[id] = await deliverOne(db, undefined, id)
        })
        await expect.poll(() => Object.keys(results).length, { timeout: 10000 }).toBe(2)
        expect(results).toEqual({ [cancelled]: false, [valid]: true })
        expect(seen.sort()).toEqual([cancelled, valid].sort())
        const notices = await db.reminder.findMany({ where: { noticeAt: { not: null } } })
        expect(notices).toMatchObject([
          { id: valid, status: 'inbox', title: expect.stringContaining('补测') },
        ])
        expect(await db.reminder.count({ where: { status: 'pending' } })).toBe(1)
      } finally {
        await queue.stop()
      }
    } finally {
      await cleanup()
    }
  }, 30000)
})
