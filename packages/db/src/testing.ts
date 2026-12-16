import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { Client } from 'pg'
import { createDb } from './index.js'

// Use migrations verbatim, including the PostgreSQL checks and partial indexes.
export async function setupTestDb(url: string) {
  const schema = 'test_' + randomUUID().replaceAll('-', '')
  const admin = new Client({ connectionString: url })
  await admin.connect()
  const db = createDb(url, schema)
  const cleanup = async () => {
    try {
      await db.$disconnect()
      await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
    } finally {
      await admin.end()
    }
  }
  try {
    await admin.query('CREATE SCHEMA ' + schema)
    await admin.query('SET search_path TO ' + schema)
    const dir = new URL('../prisma/migrations/', import.meta.url)
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (entry.isDirectory())
        await admin.query(await readFile(new URL(entry.name + '/migration.sql', dir), 'utf8'))
    }
    return { db, schema, cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}
