import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Activity } from '@offermaster/contracts'
import { schedule } from '@offermaster/domain'
import { reminderText } from './delivery.js'
import { draftSchema } from '@offermaster/contracts'
import { emptyDraft } from '@offermaster/contracts'

const event: Activity = {
  id: randomUUID(),
  title: '二面',
  kind: 'event',
  start: '2026-12-18T08:00:00Z',
  dateOnly: false,
  timezone: 'Asia/Shanghai',
  reminders: [1440, 60, 10],
  status: 'pending',
  note: '',
  url: '',
}
const exam: Activity = {
  ...event,
  kind: 'window',
  start: '2026-12-16T09:00:00Z',
  end: '2026-12-18T10:00:00Z',
  duration: 90,
  reminders: [1440, 120],
  remindOnOpen: true,
}

describe('reminder semantics', () => {
  it('distinguishes positions, opening, closing and latest-start messages', () => {
    const draft = { ...emptyDraft(), company: '星屿科技', role: '数据分析' }
    expect(reminderText(draft, exam, new Date(exam.start))).toBe(
      '星屿科技 · 数据分析 · 二面 · 窗口已开放 · 2026-12-18 16:30 Asia/Shanghai 最晚开始',
    )
    const noDuration = { ...exam, duration: undefined }
    expect(reminderText(draft, noDuration, new Date('2026-12-18T09:00:00Z'))).toBe(
      '星屿科技 · 数据分析 · 二面 · 2026-12-18 18:00 Asia/Shanghai 窗口截止',
    )
  })
  it('merges elapsed offsets but keeps future reminders', () => {
    const now = Date.parse('2026-12-18T07:20:00Z')
    expect(schedule(event, now).map((x) => +x.due)).toEqual([now, Date.parse('2026-12-18T07:50Z')])
    expect(schedule(event, Date.parse(event.start) + 1)).toEqual([])
    for (const status of ['done', 'cancelled'] as const)
      expect(schedule({ ...event, status }, now)).toEqual([])
  })

  it('accounts for writing time only for finish-by windows, and keeps the opening independent', () => {
    const offsets = (item: Activity) =>
      schedule(item, 0).map((x) => x.due.toISOString().slice(0, 16))
    expect(offsets(exam)).toEqual(['2026-12-16T09:00', '2026-12-17T08:30', '2026-12-18T06:30'])
    expect(offsets({ ...exam, duration: undefined, remindOnOpen: false })).toEqual([
      '2026-12-17T10:00',
      '2026-12-18T08:00',
    ])
    expect(offsets({ ...exam, reminders: [] })).toEqual(['2026-12-16T09:00'])
  })

  it('uses local morning on date-only reminders with daylight saving', () => {
    const job = {
      ...event,
      kind: 'followup' as const,
      timezone: 'America/New_York',
      dateOnly: true,
      reminders: [0],
    }
    expect(schedule({ ...job, start: '2026-03-07' }, 0)[0].due.toISOString()).toBe(
      '2026-03-07T14:00:00.000Z',
    )
    expect(schedule({ ...job, start: '2026-03-08' }, 0)[0].due.toISOString()).toBe(
      '2026-03-08T13:00:00.000Z',
    )
  })

  it('rejects invalid ordering, unavailable duration, duplicate ids and unsafe links', () => {
    const accepts = (...activities: Activity[]) =>
      draftSchema.safeParse({ ...emptyDraft(), company: '测试', activities }).success
    expect(accepts(exam)).toBe(true)
    expect(accepts({ ...exam, end: exam.start })).toBe(false)
    expect(accepts({ ...exam, end: '2026-12-16T09:30:00Z' })).toBe(false)
    expect(accepts({ ...exam, timezone: 'foo' })).toBe(false)
    expect(accepts(exam, exam)).toBe(false)
    expect(accepts({ ...event, url: 'javascript:alert(1)' })).toBe(false)
  })
})
