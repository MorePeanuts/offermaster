import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
const client = new Client({ connectionString: process.env.DATABASE_URL })
const baseline = '0001_workspace'
const run = (...args) =>
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', ...args], { stdio: 'inherit' })

// Verify the legacy schema against the exact checked-in SQL before recording its baseline.
// Build the reference tables in an uncommitted schema and always roll it back.
async function verifyLegacy() {
  const marker = await client.query('SELECT name FROM public.schema_migrations')
  if (marker.rows.length !== 1 || marker.rows[0].name !== '001_workspace.sql')
    throw new Error('Unsupported legacy migration history')
  const schema = 'reference_' + randomUUID().replaceAll('-', '')
  await client.query('BEGIN')
  try {
    await client.query('CREATE SCHEMA ' + schema)
    await client.query('SET LOCAL search_path TO ' + schema)
    await client.query(
      await readFile(
        new URL('./prisma/migrations/' + baseline + '/migration.sql', import.meta.url),
        'utf8',
      ),
    )
    const signature = async (name) =>
      (
        await client.query(
          `
      SELECT table_name, column_name, udt_name, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema=$1 AND table_name IN ('users','sessions','applications','history','reminders')
      ORDER BY table_name,ordinal_position`,
          [name],
        )
      ).rows
    if (JSON.stringify(await signature(schema)) !== JSON.stringify(await signature('public')))
      throw new Error('Legacy columns differ from 001_workspace.sql; refusing to baseline')
  } finally {
    await client.query('ROLLBACK')
  }
}

await client.connect()
try {
  await client.query("SELECT pg_advisory_lock(hashtext('offermaster-schema'))")
  const {
    rows: [tables],
  } = await client.query(`SELECT to_regclass('public.schema_migrations') as legacy,
    to_regclass('public._prisma_migrations') as prisma`)
  if (tables.legacy && !tables.prisma) {
    await verifyLegacy()
    run('resolve', '--applied', baseline)
  }
  run('deploy')
} finally {
  await client.end()
}
