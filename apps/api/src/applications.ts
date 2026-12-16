import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import type { Application, Draft, HistoryItem, Workspace } from '@offermaster/contracts'
import { transaction } from './db.js'
import { HttpError } from './errors.js'
import { syncSchedule } from './schedule.js'
import { batchSchema, draftSchema, editSchema, importSchema } from './validation.js'

interface AppRow {
  id: string
  version: number
  draft: Draft
  created_at: Date
  updated_at: Date
  import_id: string | null
}

function serialize(row: AppRow): Application {
  return {
    ...row.draft,
    id: row.id,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    importId: row.import_id ?? undefined,
  }
}

async function record(db: PoolClient, owner: string, row: AppRow, label: string, previous?: Draft) {
  const app = serialize(row)
  await db.query(
    'INSERT INTO history(owner_id,app_id,version,label,snapshot) VALUES ($1,$2,$3,$4,$5)',
    [owner, app.id, app.version, label, row.draft],
  )
  await syncSchedule(db, owner, app, previous?.activities || [])
  return app
}

async function create(db: PoolClient, owner: string, draft: Draft, importId?: string) {
  const { rows } = await db.query<AppRow>(
    'INSERT INTO applications(owner_id,draft,import_id) VALUES ($1,$2,$3) RETURNING *',
    [owner, draft, importId],
  )
  return record(db, owner, rows[0], importId ? '从表格导入' : '创建申请')
}

async function lock(db: PoolClient, owner: string, appId: string, version: number) {
  const { rows } = await db.query<AppRow>(
    'SELECT * FROM applications WHERE owner_id=$1 AND id=$2 FOR UPDATE',
    [owner, appId],
  )
  if (!rows.length) throw new HttpError(404, '申请不存在')
  if (rows[0].version !== version) throw new HttpError(409, '申请已更新，请刷新后重试')
  return rows[0]
}

async function edit(
  db: PoolClient,
  owner: string,
  appId: string,
  input: z.infer<typeof editSchema>,
) {
  const old = await lock(db, owner, appId, input.version)
  const { rows } = await db.query<AppRow>(
    `UPDATE applications SET version=version+1,draft=$3,updated_at=clock_timestamp()
     WHERE owner_id=$1 AND id=$2 RETURNING *`,
    [owner, appId, input.draft],
  )
  return record(db, owner, rows[0], input.label, old.draft)
}

export function applicationRoutes(pool: Pool, mailMode: Workspace['mailMode']) {
  const routes = Router()

  routes.get('/workspace', async (_req, res) => {
    const owner = res.locals.owner
    const data: Workspace = await transaction(pool, async (db) => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
      const user = await db.query(
        `SELECT email,timezone,coalesce(verified_for=$2,false) AS verified,
         email_enabled AND verified_for=$2 AS "emailEnabled" FROM users WHERE id=$1`,
        [owner, mailMode],
      )
      const apps = await db.query<AppRow>(
        'SELECT * FROM applications WHERE owner_id=$1 ORDER BY updated_at DESC,id',
        [owner],
      )
      const notices = await db.query(
        `SELECT id,app_id AS "appId",title,notice_at AS at,is_read AS read
         FROM reminders WHERE owner_id=$1 AND notice_at IS NOT NULL AND status <> 'cancelled'
         ORDER BY notice_at DESC LIMIT 200`,
        [owner],
      )
      return { mailMode, user: user.rows[0], apps: apps.rows.map(serialize), notices: notices.rows }
    })
    res.json(data)
  })

  routes.post('/read', async (req, res) => {
    const { id } = z.object({ id: z.uuid().optional() }).parse(req.body)
    await pool.query(
      `UPDATE reminders SET is_read=true
       WHERE owner_id=$1 AND ($2::uuid IS NULL OR id=$2) AND notice_at IS NOT NULL AND NOT is_read`,
      [res.locals.owner, id],
    )
    res.sendStatus(204)
  })

  routes.post('/apps', async (req, res) => {
    const draft = draftSchema.parse(req.body)
    res.json(await transaction(pool, (db) => create(db, res.locals.owner, draft)))
  })

  routes.put('/apps/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id)
    const input = editSchema.parse(req.body)
    res.json(await transaction(pool, (db) => edit(db, res.locals.owner, id, input)))
  })

  routes.delete('/apps/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id)
    const { version } = editSchema.pick({ version: true }).parse(req.body)
    const owner = res.locals.owner
    await transaction(pool, async (db) => {
      await lock(db, owner, id, version)
      await db.query('DELETE FROM applications WHERE owner_id=$1 AND id=$2', [owner, id])
    })
    res.sendStatus(204)
  })

  routes.get('/apps/:id/history', async (req, res) => {
    const id = z.uuid().parse(req.params.id)
    const { rows } = await pool.query<HistoryItem>(
      `SELECT id,version,at,label,snapshot FROM history
       WHERE owner_id=$1 AND app_id=$2 ORDER BY version DESC`,
      [res.locals.owner, id],
    )
    if (!rows.length) throw new HttpError(404, '申请不存在')
    res.json(rows)
  })

  routes.post('/batch', async (req, res) => {
    const { items } = batchSchema.parse(req.body)
    // Acquire row locks in a fixed order, even for overlapping selections.
    items.sort((a, b) => a.id.localeCompare(b.id))
    await transaction(pool, async (db) => {
      for (const item of items) await edit(db, res.locals.owner, item.id, item)
    })
    res.sendStatus(204)
  })

  routes.post('/import', async (req, res) => {
    const { items } = importSchema.parse(req.body)
    const importId = randomUUID()
    await transaction(pool, async (db) => {
      for (const draft of items) await create(db, res.locals.owner, draft, importId)
    })
    res.json({ importId })
  })

  routes.post('/undo-import', async (req, res) => {
    const { importId } = z.object({ importId: z.uuid() }).parse(req.body)
    const result = await transaction(pool, async (db) => {
      const params = [res.locals.owner, importId]
      const all = await db.query(
        'SELECT id FROM applications WHERE owner_id=$1 AND import_id=$2 ORDER BY id FOR UPDATE',
        params,
      )
      const deleted = await db.query(
        'DELETE FROM applications WHERE owner_id=$1 AND import_id=$2 AND version=1',
        params,
      )
      return { deleted: deleted.rowCount, skipped: all.rows.length - (deleted.rowCount ?? 0) }
    })
    res.json(result)
  })

  return routes
}
