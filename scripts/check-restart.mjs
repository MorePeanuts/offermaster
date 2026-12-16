// Only target the isolated Compose project used by browser tests.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { emptyDraft } from '@offermaster/contracts'

const base = 'http://127.0.0.1:13180/api/'
const compose = (...args) =>
  execFileSync('docker', ['compose', '-p', 'offermaster-qa', ...args], {
    env: { ...process.env, WEB_PORT: '13180', MAILPIT_PORT: '18180' },
    stdio: 'inherit',
  })
let cookie = ''
async function api(path, body) {
  const response = await fetch(base + path, {
    headers: { 'Content-Type': 'application/json', connection: 'close', cookie },
    method: body ? 'POST' : 'GET',
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  })
  assert.ok(response.ok, path + ' ' + response.status)
  cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
  return response.status === 204 ? null : response.json()
}
await api('register', {
  email: 'reboot-' + crypto.randomUUID() + '@example.test',
  password: 'test-only-pass',
})
assert.equal((await api('workspace')).mailMode, 'preview')
compose('stop', 'worker')
let id
try {
  const activity = {
    id: crypto.randomUUID(),
    title: '服务重启回归',
    kind: 'deadline',
    start: new Date(Date.now() + 600000).toISOString(),
    dateOnly: false,
    timezone: 'Asia/Shanghai',
    status: 'pending',
    note: '',
    url: '',
    reminders: [60, 120],
  }
  id = (await api('apps', { ...emptyDraft(), company: '星屿科技', activities: [activity] })).id
  assert.equal((await api('workspace')).notices.length, 0)
  compose('stop', 'web', 'api', 'db')
} finally {
  compose('up', '-d', '--wait', '--no-build')
}
for (let i = 0; i < 15; i++) {
  const data = await api('workspace')
  assert.equal(data.apps[0].id, id)
  if (data.notices.length) {
    assert.equal(data.notices.length, 1)
    assert.match(data.notices[0].title, /服务重启回归/)
    console.log('Restart check passed: session, application and merged reminder restored.')
    process.exit(0)
  }
  await sleep(1000)
}
throw Error('Worker did not catch up after restart')
