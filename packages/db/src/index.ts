import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/client.js'

export { PrismaClient, Prisma } from './generated/client.js'
export { syncSchedule } from './schedule.js'
export { setupTestDb } from './testing.js'

export function createDb(connectionString = process.env.DATABASE_URL, schema = 'public') {
  if (!connectionString) throw new Error('DATABASE_URL is required')
  if (!/^[a-z][a-z_0-9]{0,62}$/.test(schema)) throw new Error('Invalid database schema')
  const adapter = new PrismaPg(
    {
      connectionString,
      options: '-c search_path=' + schema,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    },
    { schema },
  )
  return new PrismaClient({ adapter, transactionOptions: { maxWait: 5000, timeout: 30000 } })
}
