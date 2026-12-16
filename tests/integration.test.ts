import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Pool } from 'pg'
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyDraft, type Activity, type Application, type Workspace } from '@offermaster/contracts'
import { createApp } from './api.js'
import { migrate, openDatabase } from './db.js'
import { deliverOne } from './delivery.js'

const url = process.env.TEST_DATABASE_URL
const schema = 'test_' + randomUUID().replaceAll('-', '')
let base: string
let pool: Pool
let server: Server
const outbox: string[] = []
const capture = async (_to: string, _subject: string, text: string) => {
  outbox.push(text)
}
const job = (company = '云野') => ({ ...emptyDraft(), company })

async function start() {
  server?.close()
  server = createApp(pool, capture).listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
}

function browser() {
  let cookie = ''
  return async function request<T = unknown>(
    path: string,
    body?: unknown,
    status: number | number[] = body === undefined ? 200 : 204,
    method = body === undefined ? 'GET' : 'POST',
  ): Promise<T> {
    const result = await fetch(base + path, {
      headers: { cookie, 'Content-Type': 'application/json' },
      method,
      body: JSON.stringify(body),
    })
    const payload = await result.text()
    if (Array.isArray(status)) {
      expect(status, payload).toContain(result.status)
      return result.status as T
    }
    expect(result.status, payload).toBe(status)
    cookie = result.headers.get('set-cookie')?.split(';')[0] ?? cookie
    return (payload ? JSON.parse(payload) : undefined) as T
  }
}

describe.skipIf(!url)('HTTP + PostgreSQL + durable reminders', () => {
  beforeAll(async () => {
    const admin = openDatabase(url)
    try {
      await admin.query('CREATE SCHEMA ' + schema)
    } finally {
      await admin.end()
    }
    pool = openDatabase(url, schema)
    expect((await pool.query('SELECT current_schema() AS name')).rows[0].name).toBe(schema)
    await Promise.all([migrate(pool), migrate(pool)])
    await start()
  })

  afterAll(async () => {
    server?.close()
    if (pool) {
      try {
        await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
      } finally {
        await pool.end()
      }
    }
  })

  beforeEach(async () => {
    // All test clients use this suite's private schema, never public tables.
    if ((await pool.query('SELECT current_schema() AS name')).rows[0].name !== schema) {
      throw new Error('Unexpected test schema')
    }
    await pool.query('TRUNCATE ' + schema + '.users CASCADE')
    outbox.length = 0
  })

  it('requires authentication, isolates records and rejects cross-site forms', async () => {
    const user = browser(),
      other = browser()
    const account = { email: 'private@example.test', password: 'local-password' }
    await user('/workspace', undefined, 401)
    await user('/register', account)
    await user('/register', account, 409)
    const app = await user<Application>('/apps', job(), 200)
    await other('/register', { ...account, email: 'other@example.test' })
    expect((await other<Workspace>('/workspace')).apps).toEqual([])
    await other('/apps/' + app.id + '/history', undefined, 404)
    await other('/apps/' + app.id, { version: 1, draft: job(), label: '修改' }, 404, 'PUT')
    await other('/apps/' + app.id, { version: 1 }, 404, 'DELETE')
    await user('/logout', {})
    await user('/workspace', undefined, 401)
    await user('/login', { ...account, password: 'incorrect' }, 401)
    await user('/login', account)
    expect((await user<Workspace>('/workspace')).apps[0].id).toBe(app.id)
    expect((await fetch(base + '/logout', { method: 'POST', body: '{}' })).status).toBe(415)
  })

  it('serializes concurrent edits and preserves modified imports when undoing', async () => {
    const request = browser()
    await request('/register', { email: 'csv@example.test', password: 'local-password' })
    await request('/import', { items: [job(), job('')] }, 400)
    expect((await request<Workspace>('/workspace')).apps).toHaveLength(0)
    const { importId } = await request<{ importId: string }>(
      '/import',
      { items: [job(), job('星屿')] },
      200,
    )
    const [first, second] = (await request<Workspace>('/workspace')).apps.sort((a, b) =>
      a.id.localeCompare(b.id),
    )
    const patch = { version: 1, draft: job('编辑'), label: '手动调整' }
    await request(
      '/batch',
      {
        items: [
          { ...patch, id: first.id },
          { ...patch, id: second.id, version: 3 },
        ],
      },
      409,
    )
    expect((await request<Workspace>('/workspace')).apps.every((a) => a.version === 1)).toBe(true)
    const race = await Promise.all(
      [1, 2].map(() => request<number>('/apps/' + first.id, patch, [200, 409], 'PUT')),
    )
    expect(race.sort()).toEqual([200, 409])
    expect(await request('/apps/' + first.id + '/history')).toMatchObject([
      { version: 2, snapshot: { company: '编辑' } },
      { version: 1, snapshot: { company: first.company } },
    ])
    expect(await request('/undo-import', { importId }, 200)).toEqual({ deleted: 1, skipped: 1 })
    expect((await request<Workspace>('/workspace')).apps.map((a) => a.id)).toEqual([first.id])
  })

  it('gates email, invalidates reschedules, reclaims leases and retries without duplicate inbox notices', async () => {
    const request = browser()
    await request('/register', { email: 'notify@example.test', password: 'local-password' })
    const settings = { emailEnabled: true, timezone: 'Asia/Shanghai' }
    await request('/settings', settings, 400)
    await request('/send-code', {})
    const code = outbox.pop()!.match(/\d{6}/)![0]
    await request('/verify', { code: '000000' }, 400)
    await request('/verify', { code })
    await request('/verify', { code }, 400)
    await request('/settings', settings)
    const activity: Activity = {
      id: randomUUID(),
      title: '二面',
      kind: 'event',
      start: new Date(Date.now() + 1200_000).toISOString(),
      dateOnly: false,
      timezone: settings.timezone,
      reminders: [1440, 60, 10],
      status: 'pending',
      note: '',
      url: '',
    }
    const draft = { ...job(), activities: [activity] }
    const app = await request<Application>('/apps', draft, 200)
    const path = '/apps/' + app.id
    expect((await pool.query("SELECT * FROM reminders WHERE status='pending'")).rowCount).toBe(2)
    activity.start = new Date(Date.now() + 1800_000).toISOString()
    await request(path, { version: 1, draft, label: '改期' }, 200, 'PUT')
    expect((await pool.query("SELECT * FROM reminders WHERE status='cancelled'")).rowCount).toBe(2)
    await request(
      path,
      { version: 2, draft: { ...draft, role: '设计师' }, label: '修改岗位' },
      200,
      'PUT',
    )
    expect((await pool.query("SELECT * FROM reminders WHERE status='pending'")).rowCount).toBe(2)
    await pool.query(
      "UPDATE reminders SET status='sending',token=gen_random_uuid() WHERE status='pending' AND run_at<=now()",
    )
    const broken = async () => {
      throw new Error('SMTP temporarily offline')
    }
    expect(await deliverOne(pool, broken)).toBe(true)
    const inbox = async () => (await request<Workspace>('/workspace')).notices
    expect(await inbox()).toHaveLength(1)
    await pool.query("UPDATE reminders SET run_at=now() WHERE attempts=1 AND status='pending'")
    await Promise.all([deliverOne(pool, capture), deliverOne(pool, capture)])
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toContain('二面')
    expect(await inbox()).toHaveLength(1)
    await request('/read', { id: (await inbox())[0].id })
    expect((await inbox())[0].read).toBe(true)
    activity.status = 'done'
    await request(path, { version: 3, draft, label: '完成二面' }, 200, 'PUT')
    expect(await inbox()).toEqual([])
    expect((await pool.query("SELECT * FROM reminders WHERE status='pending'")).rowCount).toBe(0)
    await request(path, { version: 4 }, 204, 'DELETE')
    expect((await pool.query('SELECT * FROM reminders WHERE app_id=$1', [app.id])).rowCount).toBe(0)
  })

  it('requires fresh verification when moving from Mailpit to real SMTP', async () => {
    const settings = { emailEnabled: true, timezone: 'Asia/Shanghai' }
    const request = browser()
    const messages = outbox.length
    const code = async () => {
      await request('/send-code', {})
      return outbox.pop()!.match(/\d{6}/)![0]
    }
    try {
      vi.stubEnv('SMTP_HOST', 'mailpit')
      await start()
      await request('/register', { email: 'preview@example.test', password: 'local-password' })
      await request('/verify', { code: await code() })
      await request('/settings', settings)
      const stale = await code()
      expect(await request('/workspace')).toMatchObject({
        mailMode: 'preview',
        user: { verified: true, emailEnabled: true },
      })
      vi.stubEnv('SMTP_HOST', 'relay.example.test')
      await start()
      expect(await request('/workspace')).toMatchObject({
        mailMode: 'external',
        user: { verified: false, emailEnabled: false },
      })
      await request('/verify', { code: stale }, 400)
      await request('/settings', settings, 400)
      await request('/test-email', {}, 400)
      const event: Activity = {
        id: randomUUID(),
        title: '应仅站内提醒',
        kind: 'event',
        start: new Date(Date.now() + 1200_000).toISOString(),
        dateOnly: false,
        timezone: settings.timezone,
        reminders: [60],
        status: 'pending',
        note: '',
        url: '',
      }
      await request('/apps', { ...job(), activities: [event] }, 200)
      expect(await deliverOne(pool, capture)).toBe(true)
      expect((await request<Workspace>('/workspace')).notices).toHaveLength(1)
      expect(outbox).toHaveLength(messages)
      await request('/verify', { code: await code() })
      expect(await request('/workspace')).toMatchObject({
        user: { verified: true, emailEnabled: false },
      })
      await request('/settings', settings)
    } finally {
      vi.unstubAllEnvs()
      await start()
    }
  })

  it('coalesces downtime and suppresses stale email, even with multiple workers', async () => {
    const request = browser()
    await request('/register', { email: 'delay@example.test', password: 'local-password' })
    await request('/send-code', {})
    await request('/verify', { code: outbox.pop()!.match(/\d{6}/)![0] })
    await request('/settings', { timezone: 'Asia/Shanghai', emailEnabled: true })
    const event: Activity = {
      id: randomUUID(),
      title: '尚可参加',
      kind: 'event',
      start: new Date(Date.now() + 7200_000).toISOString(),
      dateOnly: false,
      timezone: 'Asia/Shanghai',
      reminders: [60, 30, 10],
      status: 'pending',
      note: '',
      url: '',
    }
    const expired = { ...event, id: randomUUID(), title: '已失效' }
    const app = await request<Application>('/apps', { ...job(), activities: [event, expired] }, 200)
    // Simulate 3 hours of downtime on the durable queue; only one event is still actionable.
    await pool.query(
      `UPDATE reminders SET due_at=due_at-interval '3 hours',
      run_at=run_at-interval '3 hours',
      expires_at=CASE WHEN activity_id=$1 THEN now()-interval '1 hour' ELSE expires_at END
      WHERE app_id=$2`,
      [expired.id, app.id],
    )
    await Promise.all(Array.from({ length: 6 }, () => deliverOne(pool, capture)))
    expect(await deliverOne(pool, capture)).toBe(false)
    const notices = (await request<Workspace>('/workspace')).notices
    expect(notices).toHaveLength(2)
    expect(notices.some((n) => n.title.startsWith('已到期'))).toBe(true)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toContain('尚可参加')
  })
})
