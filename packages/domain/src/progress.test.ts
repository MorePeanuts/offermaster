import { describe, it, expect } from 'vitest'
import {
  draftSchema,
  emptyDraft,
  type Activity,
  type Application,
  type Progress,
} from '@offermaster/contracts'
import {
  removeStep,
  changeFocus,
  nextAction,
  planProgress,
  putStep,
  withNamedStep,
} from './progress.js'
import { move } from './applications.js'

const now = '2026-12-17T08:00:00.000Z'
const ms = Date.parse(now)
const id = () => crypto.randomUUID()
const current = id()
const meeting: Activity = {
  id: id(),
  stepId: current,
  kind: 'event',
  title: '技术一面',
  status: 'pending',
  dateOnly: false,
  timezone: 'Asia/Shanghai',
  start: now,
  reminders: [60],
  url: '',
  note: '',
}
const app: Application = {
  ...withNamedStep(
    {
      ...emptyDraft(),
      company: '远帆',
      stage: '面试 / 沟通',
      step: '技术一面',
      activities: [meeting],
    },
    now,
    current,
  ),
  id: id(),
  createdAt: now,
  updatedAt: now,
  version: 1,
}
const base = { version: 1, activityId: meeting.id, stepId: current }
const plan = (decision: Progress['decision'], source = app) =>
  planProgress(source, { ...base, decision }, now).draft
const extra = {
  ...app.steps[0],
  id: id(),
  primary: false,
  stage: '测评 / 材料' as const,
  name: '补测',
}

describe('环节与确认推进', () => {
  it('删除主环节保留阶段，默认解除日程关联且不修改其他环节', () => {
    const parallel = { ...meeting, id: id(), stepId: extra.id }
    const original = putStep({ ...app, activities: [meeting, parallel] }, extra)
    const moved = removeStep(original, current, new Set())
    expect(moved).toMatchObject({ stage: app.stage, step: '', steps: [extra] })
    expect(moved.activities[0]).toEqual({ ...meeting, stepId: undefined })
    expect(moved.activities[1]).toEqual(parallel)
    expect(original.activities[0]).toEqual(meeting)
    expect(draftSchema.safeParse(moved).success).toBe(true)
    expect(() => removeStep(original, current, new Set([parallel.id]))).toThrow('只能取消')
    expect(() => removeStep(original, current, new Set(), current)).toThrow('其他环节')
  })
  it('删除并行环节时可转移日程，仅取消明确选择的待办', () => {
    const pending = { ...meeting, id: id(), stepId: extra.id }
    const done = { ...pending, id: id(), status: 'done' as const }
    const original = putStep({ ...app, activities: [meeting, pending, done] }, extra)
    const changed = removeStep(original, extra.id, new Set([pending.id]), current)
    expect(changed.step).toBe(app.step)
    expect(changed.activities.map((a) => a.stepId)).toEqual([current, current, current])
    expect(changed.activities.map((a) => a.status)).toEqual(['pending', 'cancelled', 'done'])
    expect(() => removeStep(original, extra.id, new Set([done.id]))).toThrow('只能取消')
    expect(draftSchema.safeParse(changed).success).toBe(true)
  })
  it('仅完成不会推断结果，等待反馈可以追加带本地日期的跟进', () => {
    const only = plan({ kind: 'only' })
    expect(only.steps).toEqual(app.steps)
    expect(only.activities[0].status).toBe('done')
    expect(app.activities[0].status).toBe('pending')
    const followUp = {
      ...meeting,
      id: id(),
      kind: 'followup' as const,
      dateOnly: true,
      start: '2026-12-24',
      reminders: [0],
    }
    const wait = plan({ kind: 'wait', followUp })
    expect(wait.steps[0].status).toBe('waiting')
    expect(wait.activities[1]).toEqual(followUp)
    expect(nextAction(wait, ms)).toBe('等待面试结果')
    expect(nextAction(wait, ms + 7 * 86400000)).toBe('待跟进')
    expect(nextAction(plan({ kind: 'wait' }), ms + 7 * 86400000)).toBe('建议跟进')
  })
  it('支持并行测评与多轮面试，跳转和回退不丢弃旧轮次', () => {
    const draft = putStep(app, extra)
    const test = { ...meeting, id: id(), stepId: extra.id, title: '补测' }
    const app2 = { ...app, ...draft, activities: [meeting, test], waiting: '等待确认' }
    const appointment = { ...meeting, id: id(), stepId: undefined, start: '2026-12-18T10:00:00Z' }
    const next = id()
    const decision = { kind: 'interview' as const, id: next, name: '技术二面', appointment }
    const changed = plan(decision, app2)
    expect(changed.steps.map((s) => s.status)).toEqual(['passed', 'active', 'active'])
    expect(changed.activities[2].stepId).toBe(next)
    expect(nextAction(changed, ms)).toBe('等待确认')
    const reset = planProgress(app2, { ...base, decision, resetWaiting: true }, now).draft
    expect(nextAction(reset, ms)).toBe('待参加测评')
    const moved = move({ ...app, ...changed }, '已提交')
    expect(moved.steps.every((s) => !s.primary)).toBe(true)
    expect(moved.activities[1]).toEqual(test)
    expect(changeFocus(app, '面试 / 沟通', '主管面').steps[0].primary).toBe(false)
  })
  it('录用不结案，任务不跳列，结束时只取消勾选项', () => {
    expect(plan({ kind: 'offer', id: id() })).toMatchObject({
      stage: '录用 / 决策',
      status: 'active',
    })
    const task = { ...meeting, id: id(), kind: 'deadline' as const }
    const pending = plan({ kind: 'task', task })
    expect(pending.steps).toEqual(app.steps)
    expect(nextAction(pending, ms)).toBe('待处理任务')
    const closed = plan(
      { kind: 'close', result: '未通过', cancel: [task.id] },
      { ...app, activities: [meeting, task, { ...task, id: id() }] },
    )
    expect(closed.activities.map((a) => a.status)).toEqual(['done', 'cancelled', 'pending'])
    expect(closed.steps[0].status).toBe('failed')
    expect(nextAction(closed, ms)).toBe('')
  })
  it('录用优先于并行笔试的跟进，只取消已确认的跟进，复盘留在本轮', () => {
    const follow = {
      ...meeting,
      id: id(),
      stepId: extra.id,
      kind: 'followup' as const,
      start: '2026-12-22T10:00:00Z',
    }
    const source = {
      ...app,
      ...putStep(app, { ...extra, status: 'waiting' }),
      activities: [meeting, follow],
    }
    const decision = {
      kind: 'offer' as const,
      id: id(),
      deadline: {
        ...meeting,
        id: id(),
        stepId: undefined,
        kind: 'deadline' as const,
        title: '答复 Offer',
      },
    }
    const kept = plan(decision, source)
    expect(nextAction(kept, ms)).toBe('待确认录用意向')
    expect(kept.activities[1].status).toBe('pending')
    expect(kept.activities[2].stepId).toBe(decision.id)
    const changed = planProgress(
      source,
      { ...base, decision, reviewNote: '需要准备案例', cancelFollowUps: [follow.id] },
      now,
    ).draft
    expect(changed.steps[0].note).toBe('需要准备案例')
    expect(changed.activities[1].status).toBe('cancelled')
    expect(source.activities[1].status).toBe('pending')
  })
  it('从意向投递后进入测评，普通编辑不重置等待时间', () => {
    const original = { ...app, ...emptyDraft(), company: '夏木' }
    const submitted = planProgress(
      original,
      { version: 1, decision: { kind: 'submit', id: current } },
      now,
    ).draft
    expect(submitted.stage).toBe('已提交')
    expect(
      nextAction(
        { ...submitted, progressAt: now, updatedAt: '2026-12-25T00:00:00Z' },
        ms + 8 * 86400000,
      ),
    ).toBe('建议跟进')
    const next = id()
    const result = planProgress(
      { ...original, ...submitted },
      {
        version: 1,
        stepId: current,
        decision: {
          kind: 'assessment',
          id: next,
          name: '在线笔试',
          appointment: { ...meeting, stepId: undefined },
        },
      },
      now,
    ).draft
    expect(result.stage).toBe('测评 / 材料')
    expect(result.activities[0].stepId).toBe(next)
    expect(result.steps[0].status).toBe('passed')
  })
  it('拒绝无效关联、重复操作和过期确认', () => {
    expect(() =>
      planProgress(app, { ...base, version: 2, decision: { kind: 'only' } }, now),
    ).toThrow('已更新')
    expect(() => plan({ kind: 'offer', id: current })).toThrow('已经存在')
    expect(() => plan({ kind: 'only' }, { ...app, ...plan({ kind: 'only' }) })).toThrow('待处理')
    expect(() =>
      planProgress(
        { ...app, ...putStep(app, extra) },
        { ...base, stepId: extra.id, decision: { kind: 'wait' } },
        now,
      ),
    ).toThrow('不匹配')
    expect(() => plan({ kind: 'close', result: '主动退出', cancel: [meeting.id] })).toThrow('取消')
  })
  it('同名环节按 ID 区分，主环节唯一且日程不可跨申请关联', () => {
    expect(
      draftSchema.safeParse({ ...app, steps: [app.steps[0], { ...app.steps[0], id: id() }] })
        .success,
    ).toBe(false)
    expect(
      draftSchema.safeParse({
        ...app,
        steps: [app.steps[0], { ...extra, id: current.toUpperCase() }],
      }).success,
    ).toBe(false)
    expect(
      draftSchema.safeParse({ ...app, activities: [{ ...meeting, stepId: id() }] }).success,
    ).toBe(false)
    expect(draftSchema.safeParse({ ...app, step: '其他' }).success).toBe(false)
  })
})
