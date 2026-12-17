import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { type Activity, type Application, emptyDraft } from '@offermaster/contracts'
import { draftSchema } from '@offermaster/contracts'
import { buildActivity, formValues } from './form'
import { calendarFile } from './ical'
import {
  activityText,
  conflictChecker,
  dateSpan,
  entriesOf,
  postpone,
  replaceActivity,
  section,
} from './logic'

const zone = 'Asia/Shanghai'
const stamp = (time: string) =>
  DateTime.fromISO('2026-12-18T' + time, { zone })
    .toUTC()
    .toISO()!
function event(extra: Partial<Activity> = {}): Activity {
  return {
    id: crypto.randomUUID(),
    kind: 'event',
    title: '二面',
    timezone: zone,
    dateOnly: false,
    start: stamp('17:00'),
    status: 'pending',
    reminders: [60, 10],
    url: '',
    note: '',
    ...extra,
  }
}
function records(...activities: Activity[]): Application {
  return {
    ...emptyDraft(),
    company: '星屿科技',
    id: crypto.randomUUID(),
    createdAt: stamp('10:00'),
    updatedAt: stamp('10:00'),
    version: 1,
    activities,
    stage: '面试 / 沟通',
  }
}

describe('日程编辑', () => {
  it('开放窗口只在填写交卷时长时计算最晚开始，并拒绝不可能完成的考试', () => {
    const form = formValues(
      zone,
      event({ kind: 'window', start: stamp('14:00'), end: stamp('18:00') }),
    )
    const entryOnly = buildActivity(form)
    expect(activityText(entryOnly, zone)).toBe('12/18 18:00 截止')
    const timed = buildActivity({ ...form, duration: '90' })
    expect(activityText(timed, zone)).toBe('12/18 16:30 最晚开始')
    expect(section(timed, DateTime.fromISO(stamp('16:31')))).toBe('late')
    expect(() => buildActivity({ ...form, duration: '241' })).toThrow('超过')
    expect(() => buildActivity({ ...form, end: '' })).toThrow('截止')
    expect(() => buildActivity({ ...form, end: form.start })).toThrow('晚于')
  })

  it('保持原时区且可区分回拨后的同名时刻，拒绝夏令时跳过的小时', () => {
    const local = formValues(
      zone,
      event({ start: '2026-11-01T06:30:00.000Z', timezone: 'America/New_York' }),
    )
    expect(local.start).toBe('2026-11-01T01:30')
    expect(buildActivity(local).start).toBe('2026-11-01T06:30:00.000Z')
    expect(buildActivity({ ...local, startOffset: -240 }).start).toBe('2026-11-01T05:30:00.000Z')
    expect(() => buildActivity({ ...local, startOffset: undefined })).toThrow('偏移')
    expect(() => buildActivity({ ...local, start: '2026-03-08T02:15' })).toThrow('有效')
  })

  it('类型变更时清理旧的时长和结束时间，不污染已保存快照和同一申请其他环节', () => {
    const item = event({ kind: 'window', duration: 30, remindOnOpen: true, end: stamp('19:00') })
    const app = records(item, event())
    const updated = buildActivity({ ...formValues(zone, item), kind: 'deadline' })
    expect(updated).not.toHaveProperty('duration')
    expect(updated).not.toHaveProperty('end')
    expect(updated).not.toHaveProperty('remindOnOpen')
    const result = draftSchema.parse(replaceActivity(app, updated))
    expect(result.activities).toEqual([updated, app.activities[1]])
    expect(app.activities[0].duration).toBe(30)
    expect(result.stage).toBe('面试 / 沟通')
  })
})

describe('工作台与月历', () => {
  it('日期事项不会因提醒时间或跨时区查看变成逾期；延后基于日历日期', () => {
    const task = event({ start: '2026-12-18', kind: 'followup', dateOnly: true })
    const now = DateTime.fromISO('2026-12-18T23:59', { zone })
    expect(section(task, now)).toBe('today')
    expect(section(task, now.plus({ minutes: 1 }))).toBe('late')
    expect(dateSpan(task, 'America/New_York')).toEqual(['2026-12-18', '2026-12-18'])
    expect(postpone(task, now.plus({ days: 5 })).start).toBe('2026-12-24')
  })

  it('在用户时区分日，跨日面试结束前仍为进行中，午夜结束不多占一天', () => {
    const overnight = event({ end: '2026-12-18T16:00:00Z' })
    expect(dateSpan(overnight, zone)).toEqual(['2026-12-18', '2026-12-18'])
    expect(dateSpan(overnight, 'Asia/Tokyo')).toEqual(['2026-12-18', '2026-12-19'])
    expect(section(overnight, DateTime.fromISO(stamp('23:30')))).toBe('ongoing')
    expect(section(overnight, DateTime.fromISO(overnight.end!))).toBe('late')
  })

  it('重叠时长按真实交集，忽略接续、取消以及当前场次；无法推断结束时单独提示', () => {
    const meeting = event({ end: stamp('18:30') })
    const entries = entriesOf([
      records(
        meeting,
        event({ start: stamp('16:00'), end: stamp('17:00') }),
        event({ start: stamp('17:45'), end: stamp('19:00') }),
        event({ status: 'cancelled', end: stamp('18:00') }),
        event(),
      ),
    ])
    const warnings = conflictChecker(entries, zone)(meeting, entries[0].app.id)
    expect(warnings).toHaveLength(2)
    expect(warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('45 分钟'),
        expect.stringContaining('可能冲突'),
      ]),
    )
  })

  it('倒推连续作答时段并在预约后保留官方窗口，改期后重新计算', () => {
    const exam = event({ kind: 'window', start: stamp('09:00'), end: stamp('18:00'), duration: 90 })
    const meeting = event({ start: stamp('16:00'), end: stamp('17:00') })
    const check = conflictChecker(entriesOf([records(meeting)]), zone)
    expect(check(exam, 'x')[0]).toContain('14:30')
    const slot = check.slot(exam, 'x', Date.parse(stamp('10:00')))!
    expect(slot.start).toBe(Date.parse(stamp('14:30')))
    expect(slot.end).toBe(Date.parse(stamp('16:00')))
    expect(check.slot(exam, 'x', Date.parse(stamp('14:31')))).toBeNull()
    const reserved = { ...exam, reservedAt: stamp('14:30') }
    expect(check(reserved, 'x')).toEqual([])
    expect(activityText(reserved, zone)).toContain('14:30')
    expect(calendarFile(reserved, '考试')).toContain('DTEND:20261218T080000Z')
    expect(
      conflictChecker(entriesOf([records({ ...meeting, status: 'cancelled' })]), zone).slot(
        exam,
        'x',
        0,
      )?.start,
    ).toBe(Date.parse(stamp('16:30')))
    expect(exam.end).toBe(stamp('18:00'))
  })
  it('灵活考试要求足够长的连续空档，不能拼接多个短间隙或重复扣除重叠会议', () => {
    const exam = event({ kind: 'window', start: stamp('14:00'), end: stamp('18:00'), duration: 90 })
    const meetings = entriesOf([
      records(
        event({ start: stamp('15:15'), end: stamp('16:20') }),
        event({ start: stamp('15:20'), end: stamp('16:45') }),
      ),
    ])
    expect(conflictChecker(meetings, zone)(exam, 'exam-app')).toEqual([
      expect.stringContaining('连续'),
    ])
    expect(conflictChecker(meetings, zone)({ ...exam, duration: 75 }, 'exam-app')).toEqual([])
  })
})

describe('日历导出', () => {
  it('使用 UTC 瞬时值和 CRLF，防止备注注入事件，按字节折行保留中文', () => {
    const file = calendarFile(
      event({ note: '笔试'.repeat(80) + '\r\nBEGIN:VEVENT', end: stamp('18:00') }),
      '甲,乙',
    )
    expect(file).toContain('DTSTART:20261218T090000Z\r\nDTEND:20261218T100000Z')
    expect(file.match(/\r\nBEGIN:VEVENT/g)).toHaveLength(1)
    expect(file.replaceAll('\r\n ', '')).toContain('笔试'.repeat(80))
    expect(file.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(
      true,
    )
  })

  it('日期截止按全天导出，即使遇到跨年也给出次日排他性结束日期', () => {
    const file = calendarFile(
      event({ kind: 'deadline', start: '2026-12-31', dateOnly: true }),
      '甲',
    )
    expect(file).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101')
    expect(file).toContain('TRANSP:TRANSPARENT')
  })
})

describe('工作台行动提示', () => {
  it('区分无日程的申请、旧跟进、冲突与临近截止，忽略已暂停或结束的等待项', async () => {
    const { attentionItems } = await import('./attention')
    const now = DateTime.fromISO(stamp('09:00'), { zone })
    const idle: Application = { ...records(), stage: '已提交', progressAt: '2026-11-01T01:00:00Z' }
    const unscheduled = records()
    const timed = records(
      event({ end: stamp('18:00') }),
      event({ start: stamp('17:30'), end: stamp('18:30') }),
      event({ kind: 'deadline' }),
    )
    const apps: Application[] = [
      idle,
      unscheduled,
      timed,
      { ...idle, status: 'paused' },
      { ...idle, status: 'closed' },
    ]
    const entries = entriesOf(apps)
    const groups = attentionItems({
      apps,
      entries,
      conflicts: conflictChecker(entries, zone, now.toMillis()),
      now,
    })
    expect(groups.idle).toEqual([idle])
    expect(groups.unscheduled).toEqual([unscheduled])
    expect(groups.collisions).toHaveLength(2)
    expect(groups.deadlines).toHaveLength(1)
  })
})
