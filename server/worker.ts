import { setTimeout as sleep } from 'node:timers/promises'
import { migrate, openDatabase } from './db.js'
import { deliverOne } from './delivery.js'
import { smtp } from './mail.js'

const db = openDatabase()
const send = smtp()
await migrate(db)
let stopping = false
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stopping = true
  })
let cleaned = 0
while (!stopping) {
  try {
    if (Date.now() - cleaned > 3600_000) {
      await db.query('DELETE FROM sessions WHERE expires<now()')
      cleaned = Date.now()
    }
    if (await deliverOne(db, send)) continue
  } catch (error) {
    console.error('Reminder worker failed', error instanceof Error ? error.name : 'unknown')
  }
  await sleep(2000)
}
await db.end()
