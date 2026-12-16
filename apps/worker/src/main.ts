import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { createDb } from '@offermaster/db'
import { smtp } from '@offermaster/integrations'
import { openReminderQueue } from '@offermaster/integrations/queue'
import { deliverOne } from './delivery.js'
import { publishDue } from './outbox.js'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is required')
const stop = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort())
const queue = await openReminderQueue(url)
const db = createDb(url)
const send = smtp()

// Compose waits until a consumer is registered and the first DB scan has succeeded.
let lastScan = 0
const health = createServer((_request, response) => {
  response.writeHead(Date.now() - lastScan < 30_000 ? 204 : 503).end()
})

try {
  await queue.consume(async (id) => {
    await deliverOne(db, send, id)
  })
  health.listen(3001, '127.0.0.1')
  let cleaned = 0
  while (!stop.signal.aborted) {
    try {
      await publishDue(db, queue)
      lastScan = Date.now()
      if (Date.now() - cleaned > 3600_000) {
        await db.session.deleteMany({ where: { expires: { lt: new Date() } } })
        cleaned = Date.now()
      }
    } catch (error) {
      console.error('Reminder outbox scan failed', error instanceof Error ? error.name : 'unknown')
    }
    await sleep(2000, undefined, { signal: stop.signal }).catch((error) => {
      if (!stop.signal.aborted) throw error
    })
  }
} finally {
  health.close()
  try {
    await queue.stop()
  } finally {
    await db.$disconnect()
  }
}
