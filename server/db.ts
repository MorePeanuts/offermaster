import { readdir, readFile } from 'node:fs/promises'
import { Pool, type PoolClient } from 'pg'

export function openDatabase(connectionString = process.env.DATABASE_URL, schema?: string) {
  if (!connectionString) throw new Error('DATABASE_URL is required')
  const pool = new Pool({
    connectionString,
    options: schema ? `-c search_path=${schema}` : undefined,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  })
  pool.on('error', (error) => console.error('Idle PostgreSQL connection failed', error.name))
  return pool
}

export async function transaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await fn(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

// The web and worker containers may boot in parallel.
export async function migrate(pool: Pool) {
  const dir = 'server/migrations'
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  await transaction(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('offermaster-schema'))")
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)')
    for (const name of files) {
      const applied = await db.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name])
      if (applied.rowCount) continue
      await db.query(await readFile(`${dir}/${name}`, 'utf8'))
      await db.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name])
    }
  })
}
