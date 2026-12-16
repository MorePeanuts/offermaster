// Exercise only an isolated local fixture using its private loopback interface.
// Run via docker exec -i ... node --input-type=module before and after the upgrade.
import assert from 'node:assert/strict'
const credentials = { email: 'migration@example.test', password: 'migration-test-only' }
let cookie = ''
async function api(path, body, method = body ? 'POST' : 'GET') {
  const response = await fetch('http://127.0.0.1:3000/api/' + path, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
  cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
  if (!response.ok) throw new Error(path + ' ' + response.status + ' ' + (await response.text()))
  return response.status === 204 ? null : response.json()
}
const write = process.argv.includes('seed')
await api(write ? 'register' : 'login', credentials)
if (write) {
  const activity = {
    id: crypto.randomUUID(),
    kind: 'event',
    start: new Date(Date.now() + 7200000).toISOString(),
    dateOnly: false,
    timezone: 'Asia/Shanghai',
    reminders: [1440, 10],
    title: '迁移前预约的二面',
    note: '',
    url: '',
    status: 'pending',
  }
  const draft = {
    company: '旧版迁移验证',
    role: '平台工程师',
    type: '校招',
    plan: '秋招',
    stage: '面试 / 沟通',
    step: '二面',
    status: 'active',
    result: '',
    waiting: '',
    batch: '',
    city: '',
    channel: '',
    url: '',
    notes: '',
    tags: ['原始标签'],
    extra: { 编号: '001' },
    activities: [activity],
  }
  const app = await api('apps', draft)
  await api(
    'apps/' + app.id,
    { draft: { ...draft, notes: '保留历史' }, label: '旧版编辑', version: 1 },
    'PUT',
  )
}
const { apps, notices } = await api('workspace')
assert.equal(apps.length, 1)
const [app] = apps
assert.equal(app.version, 2)
assert.equal(app.notes, '保留历史')
assert.equal(app.extra.编号, '001')
assert.equal(app.activities[0].title, '迁移前预约的二面')
const history = await api('apps/' + app.id + '/history')
assert.equal(history.length, 2)
assert.equal(history[1].snapshot.notes, '')
assert.equal(history[0].label, '旧版编辑')
assert.equal(notices.length, write ? 0 : 1)
if (!write) {
  assert.equal(notices[0].appId, app.id)
  assert.match(notices[0].title, /迁移前预约的二面/)
}
console.log(
  write
    ? 'Legacy records ready'
    : 'Migrated login, edits, snapshots, activity and due reminder verified',
)
