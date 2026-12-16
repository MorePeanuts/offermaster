import { createApp } from './api.js'
import { openDatabase, migrate } from './db.js'
import { smtp } from './mail.js'

const db = openDatabase()
await migrate(db)
const server = createApp(db, smtp()).listen(3000, () =>
  console.log('OfferMaster HTTP listening on 3000'),
)
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close(() => void db.end()))
}
