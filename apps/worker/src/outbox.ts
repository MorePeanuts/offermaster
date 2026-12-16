import type { PrismaClient } from '@offermaster/db'
import type { ReminderQueue } from '@offermaster/integrations/queue'

// The API commits reminders in the same transaction as the application edit.
// A failed publish leaves the row eligible. Replays are safe both at the
// queue's singleton index and at the delivery transaction's lease check.
export async function publishDue(db: PrismaClient, queue: ReminderQueue) {
  const due = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM reminders
    WHERE status IN ('pending', 'sending') AND run_at <= now()
    ORDER BY run_at, id LIMIT 200
  `
  await queue.publish(due.map(({ id }) => id))
}
