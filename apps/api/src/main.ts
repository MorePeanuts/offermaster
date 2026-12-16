import { createDb } from '@offermaster/db'
import { smtp } from '@offermaster/integrations'
import { createApp } from './api.js'

const db = createDb()
const app = await createApp(db, smtp())
await app.listen(3000)

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await app.close()
    await db.$disconnect()
  })
}
