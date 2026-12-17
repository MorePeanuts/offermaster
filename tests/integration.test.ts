import { randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { setupTestDb } from '@offermaster/db/testing'
import type { PrismaClient } from '@offermaster/db'
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyDraft, type Activity, type Application, type Workspace } from '@offermaster/contracts'
import { createApp } from '../apps/api/src/api.js'
import { deliverOne } from '../apps/worker/src/delivery.js'

const url = process.env.TEST_DATABASE_URL
let base: string
let pool: PrismaClient
let testDb: Awaited<ReturnType<typeof setupTestDb>>
let server: INestApplication
const outbox: string[] = []
const capture = async (_to: string, _subject: string, text: string) => {
  outbox.push(text)
}
const job = (company = '云野') => ({ ...emptyDraft(), company })

async function start() {
  await server?.close()
  server = await createApp(pool, capture)
  await server.listen(0, '127.0.0.1')
  base = (await server.getUrl()) + '/api'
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
    testDb = await setupTestDb(url!)
    pool = testDb.db
    await start()
  })

  afterAll(async () => {
    await server?.close()
    await testDb?.cleanup()
  })

  beforeEach(async () => {
    const [current] = await pool.$queryRaw<{ name: string }[]>`SELECT current_schema() AS name`
    expect(current.name).toBe(testDb.schema)
    await pool.user.deleteMany()
    outbox.length = 0
  })

  it('previews without writing, commits once and restores linked steps, history and reminders', async () => {
    const request = browser(),
      other = browser()
    await request('/register', { email: 'steps@example.test', password: 'local-password' })
    await other('/register', { email: 'othersteps@example.test', password: 'local-password' })
    const now = new Date().toISOString()
    const step = {
      id: randomUUID(),
      name: '一面',
      stage: '面试 / 沟通',
      status: 'active',
      primary: true,
      recordedAt: now,
      updatedAt: now,
      note: '重点复习',
    }
    const first: Activity = {
      id: randomUUID(),
      title: '视频会话',
      stepId: step.id,
      kind: 'event',
      status: 'pending',
      start: new Date(Date.now() + 86400000).toISOString(),
      dateOnly: false,
      timezone: 'Asia/Shanghai',
      reminders: [60],
      note: '',
      url: '',
    }
    const parallel = {
      ...first,
      id: randomUUID(),
      title: '材料',
      kind: 'deadline',
      stepId: undefined,
    }
    const original = {
      ...job(),
      stage: step.stage,
      step: step.name,
      steps: [step],
      activities: [first, parallel],
    }
    const app = await request<Application>('/apps', original, 200)
    const link = '/apps/' + app.id
    const path = link + '/progress'
    const next = {
      ...first,
      id: randomUUID(),
      title: '二面',
      stepId: undefined,
      start: new Date(Date.now() + 2 * 86400000).toISOString(),
    }
    const command = {
      version: 1,
      activityId: first.id,
      stepId: step.id,
      decision: { kind: 'interview', id: randomUUID(), name: '二面', appointment: next },
    }
    const pending = () =>
      pool.reminder.findMany({ where: { status: 'pending' }, orderBy: { activityId: 'asc' } })
    const initial = await pending()
    expect(initial).toHaveLength(2)
    for (const url of [path, path + '/preview']) {
      await other(url, command, 404)
      await request(url, { ...command, stepId: randomUUID() }, 400)
      await request(url, { ...command, activityId: randomUUID() }, 400)
    }
    const preview = await request<{ draft: Application; nextAction: string }>(
      path + '/preview',
      command,
      200,
    )
    expect(preview.draft.activities[2].stepId).toBe(command.decision.id)
    expect(preview.nextAction).toBe('待处理任务')
    expect(await pending()).toEqual(initial)
    expect(await pool.history.count()).toBe(1)
    const results = await Promise.all([
      request<number>(path, command, [200, 409]),
      request<number>(path, command, [200, 409]),
    ])
    expect(results.sort()).toEqual([200, 409])
    await request(path + '/preview', command, 409)
    const updated = (await request<Workspace>('/workspace')).apps[0]
    expect(updated.steps.map((s) => s.status)).toEqual(['passed', 'active'])
    expect(updated.activities).toEqual(preview.draft.activities)
    expect(await pool.history.count()).toBe(2)
    const jobs = await pending()
    expect(jobs.map((j) => j.activityId).sort()).toEqual([parallel.id, next.id].sort())
    expect(jobs.find((j) => j.activityId === parallel.id)).toEqual(
      initial.find((j) => j.activityId === parallel.id),
    )
    await request(link, { version: 2, draft: original, label: '恢复一面' }, 200, 'PUT')
    expect((await pending()).map((j) => j.activityId).sort()).toEqual(
      [first.id, parallel.id].sort(),
    )
    expect((await request<Workspace>('/workspace')).apps[0].steps).toEqual([step])
    await request(link, { version: 3 }, 204, 'DELETE')
    expect(await pool.step.count()).toBe(0)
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

  it('previews conflicts for the owner only, excluding the session being completed', async () => {
    const owner = browser(),
      other = browser()
    const meeting = {
      id: randomUUID(),
      kind: 'event',
      title: '初面',
      start: '2035-02-11T08:00:00Z',
      end: '2035-02-11T09:00:00Z',
      timezone: 'Asia/Shanghai',
      dateOnly: false,
      reminders: [],
      note: '',
      url: '',
      status: 'pending',
    }
    for (const [request, email] of [
      [owner, 'owner'],
      [other, 'other'],
    ] as const) {
      await request('/register', {
        email: email + '-conflict@example.test',
        password: 'local-password',
      })
      await request('/apps', { ...job(email), activities: [meeting] }, 200)
    }
    const app = await owner<Application>('/apps', { ...job('current'), activities: [meeting] }, 200)
    const command = {
      version: 1,
      activityId: meeting.id,
      decision: {
        kind: 'interview',
        id: randomUUID(),
        name: '二面',
        appointment: { ...meeting, id: randomUUID() },
      },
    }
    const preview = await owner<{ warnings: string[] }>(
      '/apps/' + app.id + '/progress/preview',
      command,
      200,
    )
    expect(preview.warnings).toEqual([expect.stringContaining('owner · 初面 重叠 60 分钟')])
  })
  it('preserves waiting time across notes and schedules a confirmed window reservation', async () => {
    const request = browser()
    await request('/register', { email: 'window@example.test', password: 'local-password' })
    const created = await request<Application>('/apps', job(), 200)
    const link = '/apps/' + created.id
    const submitted = await request<Application>(
      link + '/progress',
      { version: 1, decision: { kind: 'submit', id: randomUUID() } },
      200,
    )
    const edited = await request<Application>(
      link,
      { version: 2, label: '备注', draft: { ...submitted, notes: '补充说明' } },
      200,
      'PUT',
    )
    expect(edited.progressAt).toBe(submitted.progressAt)
    const reservedAt = '2035-01-01T06:30:00.000Z'
    const appointment = {
      id: randomUUID(),
      kind: 'window',
      title: '笔试',
      start: '2035-01-01T01:00:00Z',
      end: '2035-01-01T10:00:00Z',
      duration: 90,
      reservedAt,
      timezone: 'Asia/Shanghai',
      dateOnly: false,
      reminders: [10],
      note: '',
      url: '',
      status: 'pending',
    }
    const decision = { kind: 'assessment', id: randomUUID(), name: '笔试', appointment }
    await request(
      link + '/progress',
      {
        version: 3,
        decision: { ...decision, appointment: { ...appointment, reservedAt: appointment.end } },
      },
      400,
    )
    await request(link + '/progress', { version: 3, stepId: submitted.steps[0].id, decision }, 200)
    const [app] = (await request<Workspace>('/workspace')).apps
    expect(app.activities[0]).toMatchObject({ reservedAt, stepId: decision.id })
    const reminder = await pool.reminder.findFirstOrThrow({
      where: { activityId: appointment.id, status: 'pending' },
    })
    expect(reminder.dueAt.getTime()).toBe(Date.parse(reservedAt) - 600000)
  })
  it('rolls back stale batches and serializes concurrent edits', async () => {
    const request = browser()
    await request('/register', { email: 'concurrency@example.test', password: 'local-password' })
    await request('/apps', job(''), 400)
    expect((await request<Workspace>('/workspace')).apps).toHaveLength(0)
    await request('/apps', job(), 200)
    await request('/apps', job('星屿'), 200)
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
  })

  it('keeps calendar dates distinct from UTC instants and preserves reminder identity on reorder', async () => {
    const request = browser()
    await request('/register', { email: 'dates@example.test', password: 'local-password' })
    const day: Activity = {
      id: randomUUID(),
      kind: 'window',
      title: '补测',
      start: '2031-04-05',
      end: '2031-04-07',
      dateOnly: true,
      timezone: 'America/Los_Angeles',
      status: 'pending',
      note: '',
      url: '',
      remindOnOpen: false,
      reminders: [10],
    }
    const instant: Activity = {
      ...day,
      id: randomUUID(),
      dateOnly: false,
      start: '2031-04-04T23:00:00Z',
      end: '2031-04-05T02:00:00Z',
      duration: 90,
    }
    const draft = { ...job(), activities: [day, instant], extra: { 编号: '001' }, tags: ['A', 'B'] }
    const app = await request<Application>('/apps', draft, 200)
    const rows = await pool.activity.findMany({ orderBy: { position: 'asc' } })
    expect(rows[0].startsOn?.toISOString()).toBe('2031-04-05T00:00:00.000Z')
    expect(rows[0].startsAt).toBeNull()
    expect(rows[1].startsOn).toBeNull()
    expect(rows[1].startsAt?.toISOString()).toBe('2031-04-04T23:00:00.000Z')
    const ids = () =>
      pool.reminder.findMany({ select: { id: true, status: true }, orderBy: { id: 'asc' } })
    const before = await ids()
    expect(before).toHaveLength(2)
    await request(
      '/apps/' + app.id,
      { draft: { ...draft, activities: [instant, day] }, version: 1, label: '调整顺序' },
      200,
      'PUT',
    )
    const workspace = await request<Workspace>('/workspace')
    expect(workspace.apps[0]).toMatchObject({
      ...draft,
      activities: [
        { ...instant, start: rows[1].startsAt?.toISOString(), end: rows[1].endsAt?.toISOString() },
        day,
      ],
    })
    expect(await ids()).toEqual(before)
    await request('/apps/' + app.id, { version: 2 }, 204, 'DELETE')
    expect(await pool.activity.count()).toBe(0)
    expect(await ids()).toEqual([])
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
    expect(await pool.reminder.count({ where: { status: 'pending' } })).toBe(2)
    activity.start = new Date(Date.now() + 1800_000).toISOString()
    await request(path, { version: 1, draft, label: '改期' }, 200, 'PUT')
    expect(await pool.reminder.count({ where: { status: 'cancelled' } })).toBe(2)
    await request(
      path,
      { version: 2, draft: { ...draft, role: '设计师' }, label: '修改岗位' },
      200,
      'PUT',
    )
    expect(await pool.reminder.count({ where: { status: 'pending' } })).toBe(2)
    await pool.$executeRaw`UPDATE reminders SET status='sending',token=gen_random_uuid() WHERE status='pending' AND run_at<=now()`
    const broken = async () => {
      throw new Error('SMTP temporarily offline')
    }
    expect(await deliverOne(pool, broken)).toBe(true)
    const inbox = async () => (await request<Workspace>('/workspace')).notices
    expect(await inbox()).toHaveLength(1)
    await pool.$executeRaw`UPDATE reminders SET run_at=now() WHERE attempts=1 AND status='pending'`
    await Promise.all([deliverOne(pool, capture), deliverOne(pool, capture)])
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toContain('二面')
    expect(await inbox()).toHaveLength(1)
    await request('/read', { id: (await inbox())[0].id })
    expect((await inbox())[0].read).toBe(true)
    activity.status = 'done'
    await request(path, { version: 3, draft, label: '完成二面' }, 200, 'PUT')
    expect(await inbox()).toEqual([])
    expect(await pool.reminder.count({ where: { status: 'pending' } })).toBe(0)
    await request(path, { version: 4 }, 204, 'DELETE')
    expect(await pool.reminder.count({ where: { appId: app.id } })).toBe(0)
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
    await pool.$executeRaw`UPDATE reminders SET due_at=due_at-interval '3 hours',
      run_at=run_at-interval '3 hours',
      expires_at=CASE WHEN activity_id=${expired.id}::uuid THEN now()-interval '1 hour' ELSE expires_at END
      WHERE app_id=${app.id}::uuid`
    await Promise.all(Array.from({ length: 6 }, () => deliverOne(pool, capture)))
    expect(await deliverOne(pool, capture)).toBe(false)
    const notices = (await request<Workspace>('/workspace')).notices
    expect(notices).toHaveLength(2)
    expect(notices.some((n) => n.title.startsWith('已到期'))).toBe(true)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toContain('尚可参加')
  })
})
