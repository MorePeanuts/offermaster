import {
  draftSchema,
  type Activity,
  type Application,
  type Draft,
  type Progress,
  type Step,
} from '@offermaster/contracts'
import { closeDraft, upcoming } from './applications.js'
import { targetMs } from './time.js'

export const stepLabels = {
  active: '进行中',
  waiting: '等待结果',
  done: '已完成',
  passed: '已通过',
  failed: '未通过',
  cancelled: '已取消',
}

export const primaryStep = (draft: Draft) => draft.steps.find((s) => s.primary)

export function putStep(draft: Draft, step: Step): Draft {
  const steps = draft.steps.map((s) =>
    s.id === step.id ? step : step.primary && s.primary ? { ...s, primary: false } : s,
  )
  if (!draft.steps.some((s) => s.id === step.id)) steps.push(step)
  const primary = steps.find((s) => s.primary)
  return { ...draft, steps, step: primary?.name ?? '', stage: primary?.stage ?? draft.stage }
}

// Removing a step never removes an activity. Only explicitly selected pending reminders stop.
export function removeStep(
  draft: Draft,
  id: string,
  cancel: ReadonlySet<string>,
  transferTo?: string,
): Draft {
  const removed = draft.steps.find((step) => step.id === id)
  requireValid(removed, '找不到要删除的环节')
  const steps = draft.steps.filter((s) => s.id !== id)
  requireValid(!transferTo || steps.some((s) => s.id === transferTo), '请选择同一申请下的其他环节')
  const pending = new Set(
    draft.activities.filter((a) => a.stepId === id && a.status === 'pending').map((a) => a.id),
  )
  requireValid(
    [...cancel].every((key) => pending.has(key)),
    '只能取消该环节下的待处理日程',
  )
  return {
    ...draft,
    steps,
    step: removed.primary ? '' : draft.step,
    activities: draft.activities.map((a) =>
      a.stepId === id
        ? {
            ...a,
            stepId: transferTo || undefined,
            status: cancel.has(a.id) ? 'cancelled' : a.status,
          }
        : a,
    ),
  }
}

// Changes in the quick editor start a new round without overwriting prior rounds.
export function withNamedStep(draft: Draft, now: string, id: string): Draft {
  const name = draft.step.trim()
  if (primaryStep(draft)) return draft
  if (!name) return { ...draft, step: '' }
  return putStep(draft, {
    id,
    name,
    stage: draft.stage,
    primary: true,
    status: draft.status === 'closed' ? 'done' : 'active',
    recordedAt: now,
    updatedAt: now,
    note: '',
  })
}

export function changeFocus<T extends Draft>(draft: T, stage: Draft['stage'], name: string): T {
  const current = primaryStep(draft)
  if (current && current.stage === stage && current.name === name.trim()) return draft
  return {
    ...draft,
    stage,
    step: name.trim(),
    steps: draft.steps.map((s) => (s.primary ? { ...s, primary: false } : s)),
  }
}

export class ProgressError extends Error {}

function requireValid(value: unknown, message: string): asserts value {
  if (!value) throw new ProgressError(message)
}

// Deterministic preview and commit. Callers supply the clock and IDs. No I/O or implicit outcomes.
export function planProgress(app: Application, input: Progress, now: string) {
  const { decision: d, activityId, stepId } = input
  requireValid(input.version === app.version, '申请已更新，请重新确认')
  const original = app.activities.find((a) => a.id === activityId)
  const item = input.editedActivity ?? original
  requireValid(
    !input.editedActivity ||
      (original &&
        input.editedActivity.id === activityId &&
        input.editedActivity.status === 'done'),
    '只能同步编辑本次完成的日程',
  )
  let step = app.steps.find((s) => s.id === stepId)
  requireValid(!activityId || original?.status === 'pending', '只能完成该申请下的待处理日程')
  requireValid(!stepId || step, '关联环节不存在')
  requireValid(d.kind === 'only' || app.status !== 'closed', '请先恢复申请')
  requireValid(d.kind !== 'only' || item, '请选择待完成日程')
  requireValid(d.kind === 'only' || !item?.stepId || item.stepId === stepId, '日程与环节不匹配')
  const { id, version, createdAt, updatedAt, progressAt, ...base } = app
  let draft: Draft = {
    ...base,
    activities: app.activities.map((a) =>
      a === original && item
        ? { ...item, status: 'done', stepId: d.kind === 'only' ? item.stepId : stepId }
        : a,
    ),
  }
  const changes: string[] = item ? ['完成日程「' + item.title + '」'] : []
  if (input.editedActivity) changes.unshift('保存日程编辑')
  if (input.reviewNote) {
    requireValid(step && d.kind !== 'only', '请选择复盘对应的环节')
    step = { ...step, note: [step.note, input.reviewNote].filter(Boolean).join('\n') }
    draft = putStep(draft, step)
    changes.push('追加环节复盘')
  }
  if (input.cancelFollowUps?.length) {
    const cancel = new Set(input.cancelFollowUps)
    requireValid(
      (d.kind === 'interview' ||
        d.kind === 'assessment' ||
        d.kind === 'offer' ||
        d.kind === 'negotiate') &&
        [...cancel].every((key) =>
          draft.activities.some(
            (a) =>
              a.id === key &&
              (d.kind === 'offer' || d.kind === 'negotiate' || a.stepId === step?.id) &&
              a.kind === 'followup' &&
              a.status === 'pending',
          ),
        ),
      '只能取消本次推进涉及的待处理跟进',
    )
    draft.activities = draft.activities.map((a) =>
      cancel.has(a.id) ? { ...a, status: 'cancelled' } : a,
    )
    changes.push('取消 ' + cancel.size + ' 项跟进')
  }
  if (input.resetWaiting && d.kind !== 'only' && draft.waiting) {
    draft.waiting = ''
    changes.push('恢复自动推导下一步')
  }
  function mark(status: Step['status']) {
    if (!step || step.status === status) return
    requireValid(
      ['active', 'waiting', 'done'].includes(step.status),
      '该环节已有明确结果，请先在环节中核对',
    )
    draft = putStep(draft, { ...step, status, updatedAt: now })
    changes.push(step.name + ' → ' + stepLabels[status])
  }
  function start(
    newId: string,
    name: string,
    stage: Step['stage'],
    status: Step['status'] = 'active',
  ) {
    requireValid(!draft.steps.some((s) => s.id === newId), '该环节已经存在')
    draft = putStep(draft, {
      id: newId,
      name,
      stage,
      primary: true,
      status,
      note: '',
      recordedAt: now,
      updatedAt: now,
    })
    changes.push('主环节 → ' + stage + ' · ' + name)
  }
  function schedule(a: Activity, kind: Activity['kind'], target?: string) {
    requireValid(
      a.status === 'pending' && a.kind === kind && (!a.stepId || a.stepId === target),
      '请核对新增日程的类型、状态和归属',
    )
    requireValid(!draft.activities.some((x) => x.id === a.id), '日程已存在')
    draft.activities.push({ ...a, stepId: target })
    changes.push('新增日程「' + a.title + '」')
  }
  switch (d.kind) {
    case 'only':
      break
    case 'submit':
      if (step?.stage === '意向') mark('done')
      start(d.id, '简历筛选', '已提交', 'waiting')
      if (d.followUp) schedule(d.followUp, 'followup', d.id)
      break
    case 'assessment':
      if (step?.stage === '已提交') mark('passed')
      start(d.id, d.name, '测评 / 材料')
      if (d.appointment) {
        requireValid(
          ['event', 'window', 'deadline'].includes(d.appointment.kind),
          '请选择有效的测评时间',
        )
        schedule(d.appointment, d.appointment.kind, d.id)
      }
      break
    case 'wait': {
      let target = stepId
      if (step) mark('waiting')
      else {
        requireValid(d.newId && (item || app.stage === '已提交'), '请选择等待结果的环节')
        start(d.newId, item?.title ?? '简历筛选', app.stage, 'waiting')
        target = d.newId
        draft.activities = draft.activities.map((a) =>
          a.id === activityId ? { ...a, stepId: target } : a,
        )
      }
      if (d.followUp) schedule(d.followUp, 'followup', target)
      break
    }
    case 'task':
      schedule(d.task, 'deadline', stepId)
      break
    case 'interview':
      mark('passed')
      start(d.id, d.name, '面试 / 沟通')
      if (d.appointment) schedule(d.appointment, 'event', d.id)
      break
    case 'offer':
    case 'negotiate':
      if (d.kind === 'negotiate') requireValid(app.stage === '录用 / 决策', '请先记录录用意向')
      mark(d.kind === 'offer' ? 'passed' : 'done')
      start(d.id, d.kind === 'offer' ? '确认录用意向' : d.name, '录用 / 决策')
      if (d.deadline) schedule(d.deadline, 'deadline', d.id)
      break
    case 'close':
      requireValid(
        d.cancel.every((key) =>
          draft.activities.some((a) => a.id === key && a.status === 'pending'),
        ),
        '只能取消其他待处理日程',
      )
      mark(d.result === '未通过' ? 'failed' : d.result === '接受 Offer' ? 'done' : 'cancelled')
      draft = closeDraft(draft, d.result, new Set(d.cancel))
      changes.push('结束申请 · ' + d.result + '，取消 ' + new Set(d.cancel).size + ' 项日程')
      break
  }
  requireValid(changes.length, '没有需要更新的进度')
  return { draft: draftSchema.parse(draft), changes }
}

function awaiting(stage: Draft['stage']) {
  if (stage === '面试 / 沟通') return '等待面试结果'
  if (stage === '测评 / 材料') return '等待测评或材料反馈'
  if (stage === '已提交') return '等待筛选结果'
  return '等待反馈'
}

// waiting is an explicit override. Never persist a derived label as user input.
export function nextAction(
  app: Draft & { updatedAt?: string; progressAt?: string },
  now: number,
): string {
  if (app.status === 'closed') return ''
  if (app.waiting.trim()) return app.waiting
  const step = primaryStep(app)
  if (
    app.status === 'active' &&
    app.stage === '录用 / 决策' &&
    (!step || step.status === 'active')
  ) {
    if (step?.name === '协商待遇') return '待协商待遇'
    if (step?.name === '延期决定') return '待回复录用意向'
    return '待确认录用意向'
  }
  const next = upcoming(app)[0]
  if (next) {
    const linked = app.steps.find((s) => s.id === next.stepId)
    if (next.kind === 'followup')
      return linked?.status === 'waiting' && targetMs(next) > now
        ? awaiting(linked.stage)
        : '待跟进'
    if (next.kind === 'deadline') return '待处理任务'
    if (next.kind === 'window') return '待完成测评'
    const stage = linked?.stage ?? app.stage
    if (stage === '面试 / 沟通') return '待参加面试'
    if (stage === '测评 / 材料') return '待参加测评'
    return '待参加日程'
  }
  if (app.status === 'paused') return '已暂停'
  if (step?.status === 'passed') return '待确认后续安排'
  if (step?.status === 'failed' || step?.status === 'cancelled') return '待确认申请结果'
  const completedSession =
    (step || !app.steps.length) &&
    app.activities.some(
      (a) =>
        a.stepId === step?.id && a.status === 'done' && (a.kind === 'event' || a.kind === 'window'),
    )
  if (
    step?.status === 'waiting' ||
    step?.status === 'done' ||
    completedSession ||
    app.stage === '已提交'
  ) {
    const since =
      app.progressAt ??
      (completedSession && step?.status === 'active'
        ? app.updatedAt
        : (step?.updatedAt ?? app.updatedAt))
    if (since && now - Date.parse(since) >= 7 * 86400000) return '建议跟进'
    return awaiting(app.stage)
  }
  if (app.stage === '录用 / 决策') return '待确认录用意向'
  if (app.stage === '面试 / 沟通') return '待确认面试时间'
  if (app.stage === '测评 / 材料') return '待确认测评或材料要求'
  return '准备投递'
}
