import { describe, expect, it, vi } from 'vitest'
import { emptyDraft, type Activity, type Application } from '@offermaster/contracts'
import { validateFields } from './fields'
import {
  byUrgency,
  summarize,
  similarApplications,
  identifyingDetails,
  closeDraft,
  filterApps,
  followUp,
  initialFilter,
  move,
  safeLink,
  stepOptions,
  upcoming,
} from './logic'

function application(overrides: Partial<Application>): Application {
  return {
    ...emptyDraft(),
    company: '桐雨科技',
    role: '数据分析',
    id: crypto.randomUUID(),
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-05T00:00:00Z',
    version: 2,
    ...overrides,
  }
}

const interview: Activity = {
  id: 'interview',
  kind: 'event',
  title: '二面',
  status: 'pending',
  start: '2026-12-16T09:00:00Z',
  dateOnly: false,
  timezone: 'Asia/Shanghai',
  note: '',
  url: '',
  reminders: [60],
}
const test: Activity = {
  ...interview,
  id: 'test',
  kind: 'window',
  title: '补测',
  duration: 90,
  start: '2026-12-15T00:00:00Z',
  end: '2026-12-16T10:00:00Z',
}

describe('申请记录与并行事项', () => {
  it('以最晚可开始时间排序，排除已完成事项，变更阶段不影响待办', () => {
    const app = application({
      stage: '面试 / 沟通',
      step: '技术二面',
      activities: [
        interview,
        test,
        { ...interview, id: 'done', start: '2026-12-01T00:00:00Z', status: 'done' },
      ],
    })
    const later = application({ activities: [interview] })
    expect([later, app].sort(byUrgency)).toEqual([app, later])
    expect(upcoming(app)).toEqual([test, interview])
    const moved = move(app, '录用 / 决策')
    expect(moved.step).toBe('')
    expect(upcoming(moved)).toEqual([test, interview])
    expect(app.step).toBe('技术二面')
  })
  it('仅取消明确勾选的未完成日程，保留最后阶段与历史', () => {
    const app = application({
      stage: '面试 / 沟通',
      activities: [interview, test, { ...test, id: 'previous', status: 'done' }],
    })
    const closed = closeDraft(app, '主动退出', new Set(['interview', 'previous']))
    expect(closed).toMatchObject({ status: 'closed', result: '主动退出', stage: '面试 / 沟通' })
    expect(closed.activities.map((a) => a.status)).toEqual(['cancelled', 'pending', 'done'])
    expect(app.activities[0].status).toBe('pending')
  })
  it('批量追加的跟进使用不同日程 ID，保留原场次与当地日期', () => {
    const apps = [application({ activities: [interview] }), application({})]
    const changed = apps.map((a) => followUp(a, '2026-12-23', 'Asia/Shanghai'))
    expect(changed[0].activities[0]).toEqual(interview)
    expect(changed[0].activities[1].id).not.toEqual(changed[1].activities[0].id)
    expect(changed[1].activities[0]).toMatchObject({
      kind: 'followup',
      timezone: 'Asia/Shanghai',
      start: '2026-12-23',
      dateOnly: true,
      reminders: [0],
    })
  })
  it('自定义环节只在同计划同类型同阶段复用', () => {
    const app = application({ stage: '测评 / 材料', plan: '秋招' })
    const choices = stepOptions(
      [
        { ...app, step: '英语补测' },
        { ...app, step: '英语补测' },
        { ...app, stage: '面试 / 沟通', step: '跨部门加面' },
        { ...app, plan: '春招', step: '作品集' },
        { ...app, type: '项目申请', step: '补推荐信' },
      ],
      app,
    )
    expect(choices).toEqual(['笔试', '性格测评', '英语补测'])
  })
})

describe('跨计划查询与输入校验', () => {
  it('本周日程以账户所在时区的周一为边界并排除已取消场次', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-12-16T08:00:00Z'))
      const day = (start: string, status: Activity['status'] = 'pending') =>
        application({ activities: [{ ...interview, start, status }] })
      const candidates = [
        day('2026-12-13T15:59:00Z'),
        day('2026-12-13T16:00:00Z'),
        day('2026-12-20T16:00:00Z'),
        day('2026-12-16T10:00:00Z', 'cancelled'),
      ]
      expect(filterApps(candidates, { ...initialFilter, time: 'week' }, 'Asia/Shanghai')).toEqual([
        candidates[1],
      ])
    } finally {
      vi.useRealTimers()
    }
  })
  it('搜索组合字段时区分同公司不同岗位、批次和关闭状态', () => {
    const app = application({ batch: '春招', extra: { 网申编号: 'AB-22' }, tags: ['研发'] })
    const candidates = [
      application({ ...app, id: 'other', role: '产品经理' }),
      application({ ...app, id: 'closed', status: 'closed' }),
      app,
      application({ ...app, id: 'other-batch', batch: '秋招' }),
    ]
    expect(filterApps(candidates, { ...initialFilter, search: '春招  数据 研发 ab-22' })).toEqual([
      app,
    ])
    expect(filterApps(candidates, { ...initialFilter, status: 'closed' })).toEqual([candidates[1]])
  })
  it('同岗重复投递仅提示相近的进行中记录，区分计划和编号', () => {
    const a = application({ company: 'Ａ科技', plan: '春招', id: 'abc12300' })
    const other = { ...a, id: 'def45600' }
    expect(
      similarApplications(
        [a, { ...a, status: 'closed' }, { ...a, plan: '秋招' }, { ...a, role: '财务' }],
        { ...a, company: ' a科技 ' },
      ),
    ).toEqual([a])
    expect(identifyingDetails(a, 'Asia/Shanghai')).not.toBe(
      identifyingDetails(other, 'Asia/Shanghai'),
    )
  })
  it('防止补充字段的值被空键或重名覆盖', () => {
    expect(validateFields([[' ', '123']])).toBeTruthy()
    expect(
      validateFields([
        ['编号', '1'],
        ['编号 ', '2'],
      ]),
    ).toBeTruthy()
    expect(
      validateFields([
        ['编号', '1'],
        ['', ''],
      ]),
    ).toBe('')
  })
  it('仅允许无嵌入凭据的 HTTP(S) 投递入口', () => {
    expect(safeLink('https://work.example.test/job')).toMatchObject({
      hostname: 'work.example.test',
    })
    expect(safeLink('javascript:foo()')).toBeNull()
    expect(safeLink('https://work.example.test@other.example.test')).toBeNull()
  })
})

it('概览按申请去重，跳级不计为测评，录用阶段不等于已获 Offer', () => {
  const step = {
    id: crypto.randomUUID(),
    stage: '面试 / 沟通' as const,
    primary: false,
    status: 'passed' as const,
    name: '初面',
    note: '',
    recordedAt: '',
    updatedAt: '',
  }
  expect(
    summarize([
      application({}),
      application({ stage: '录用 / 决策' }),
      application({
        stage: '录用 / 决策',
        steps: [step, { ...step, id: crypto.randomUUID(), name: '复面' }],
        status: 'closed',
        result: '接受 Offer',
      }),
    ]),
  ).toEqual({ sent: 2, interview: 1, exam: 0, offer: 1 })
})
