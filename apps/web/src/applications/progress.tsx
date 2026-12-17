import { useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Radio, Select, Tag } from 'antd'
import { DateTime } from 'luxon'
import type { Activity, Application, Profile, Progress } from '@offermaster/contracts'
import {
  nextAction,
  planProgress,
  primaryStep,
  ProgressError,
  stepLabels,
  upcoming,
} from '@offermaster/domain'
import { api, messageOf } from '../client'
import { CalendarPicker, confirmPicker, pickerValue } from '../controls'
import { useWorkspaceMutation } from '../queries'
import { buildActivity, defaultReminders, formValues } from '../schedule/form'
import { ActivityFields, readActivityFields } from '../schedule/ActivityFields'
import { PendingReview, suggestedCancellations } from './pending'
import { activityText, conflictChecker, entriesOf } from '../schedule/logic'
import { zoneLabel } from '../schedule/dates'

interface Props {
  app: Application
  item?: Activity
  apps: Application[]
  user: Profile
  close: () => void
  notify: (message: string) => void
}

const labels = {
  submit: '已投递',
  assessment: '收到笔试 / 测评',
  wait: '等待结果',
  interview: '收到下一轮面试邀请',
  task: '还有任务要处理',
  offer: '收到 Offer',
  accept: '接受 Offer',
  decline: '拒绝 Offer',
  delay: '延期决定',
  negotiate: '协商待遇',
  failed: '未通过',
  quit: '主动退出',
} as const
type Choice = keyof typeof labels
function actions(app: Application, item?: Activity): Choice[] {
  const common: Choice[] = ['assessment', 'interview', 'task', 'offer', 'failed', 'quit']
  if (app.stage === '录用 / 决策')
    return ['negotiate', 'delay', 'accept', 'decline', 'task', 'interview', 'quit']
  if (!item && app.stage === '意向') return ['submit', ...common]
  if (!item && app.stage === '已提交')
    return ['assessment', 'interview', 'wait', 'task', 'offer', 'failed', 'quit']
  return ['wait', 'interview', 'assessment', 'offer', 'task', 'failed', 'quit']
}

export function ProgressDialog({ app, item, apps, user, close, notify }: Props) {
  const zone = user.timezone
  const choices = actions(app, item)
  const formRef = useRef<HTMLFormElement>(null)
  const check = useMemo(
    () =>
      conflictChecker(
        entriesOf(apps).filter((e) => e.app.id !== app.id || e.item.id !== item?.id),
        zone,
        Date.now(),
      ),
    [apps, app.id, item?.id, zone],
  )
  const current = primaryStep(app)
  const [target, setTarget] = useState(
    item?.stepId ?? (!item || app.steps.length === 1 ? current?.id : undefined),
  )
  const [choice, setChoice] = useState<Choice>(
    !item &&
      (app.stage === '面试 / 沟通' || app.stage === '测评 / 材料') &&
      (!target || current?.status === 'waiting')
      ? 'interview'
      : choices[0],
  )
  const [reviewNote, setReviewNote] = useState('')
  const [followDays, setFollowDays] = useState(7)
  const [customDay, setCustomDay] = useState('')
  const [form, setForm] = useState<ReturnType<typeof formValues>>(() => ({
    ...formValues(zone),
    start: '',
    kind: choice === 'assessment' ? ('window' as const) : ('event' as const),
    reminders: defaultReminders[choice === 'assessment' ? 'window' : 'event'],
  }))
  const [assessmentName, setAssessmentName] = useState('在线笔试')
  const [validation, setValidation] = useState('')
  const [round, setRound] = useState('')
  const [task, setTask] = useState('')
  const [follow, setFollow] = useState(false)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [manualCancel, setCancel] = useState<string[]>()
  const [reset, setReset] = useState(false)
  const [ids] = useState(() => ({ step: crypto.randomUUID(), activity: crypto.randomUUID() }))
  const mutation = useWorkspaceMutation((input: Progress) => api.progress(app.id, input))
  const busy = mutation.isPending
  const closed = app.status === 'closed'
  const closing = ['failed', 'quit', 'accept', 'decline'].includes(choice)
  const pending = upcoming(app).filter((a) => a.id !== item?.id)
  const followUps = pending.filter((a) => a.stepId === target && a.kind === 'followup')
  const offer = choice === 'offer' || choice === 'negotiate' || choice === 'delay'
  const cancellable = closing
    ? pending
    : offer
      ? pending.filter((a) => a.kind === 'followup')
      : choice === 'interview' || choice === 'assessment'
        ? followUps
        : []
  const cancel = manualCancel ?? suggestedCancellations(cancellable)
  const now = DateTime.now().setZone(zone)
  const followDay = followDays ? now.plus({ days: followDays }).toISODate()! : customDay
  const selected = app.steps.find((s) => s.id === target)
  const interview = choice === 'interview'
  const assessment = choice === 'assessment'
  const appointmentForm = { ...form, title: interview ? round : assessmentName }
  let candidate: Activity | undefined
  if ((interview || assessment) && form.start) {
    try {
      candidate = buildActivity(appointmentForm)
    } catch {
      /* Show the validation hint below. */
    }
  }
  const warnings = candidate ? check(candidate, app.id) : []
  function changeChoice(value: Choice) {
    setChoice(value)
    setDate('')
    setTime('')
    setFollow(false)
    setValidation('')
    setForm({
      ...formValues(zone),
      start: '',
      kind: value === 'assessment' ? 'window' : 'event',
      reminders: defaultReminders[value === 'assessment' ? 'window' : 'event'],
    })
    setCancel(undefined)
    mutation.reset()
  }
  function activity(kind: Activity['kind'], title: string, day: string, clock = '') {
    const start = day + (clock ? 'T' + clock : '')
    if (!day) throw new Error('请选择日期')
    return buildActivity({
      ...formValues(zone),
      id: ids.activity,
      kind,
      title,
      start,
      dateOnly: !clock,
      reminders: !clock ? [0] : defaultReminders[kind],
    })
  }

  function decision(data = new FormData()): Progress['decision'] {
    switch (choice) {
      case 'submit':
      case 'wait':
        if (follow && (!followDay || followDay < now.toISODate()!))
          throw new Error('请选择今天或之后的跟进日期')
        if (choice === 'submit')
          return {
            kind: 'submit',
            id: ids.step,
            followUp: follow ? activity('followup', '跟进申请进展', followDay) : undefined,
          }
        return {
          kind: 'wait',
          newId: ids.step,
          followUp: follow ? activity('followup', '跟进申请进展', followDay) : undefined,
        }
      case 'assessment':
      case 'interview': {
        const name = appointmentForm.title.trim()
        if (!name) throw new Error('请输入新环节名称')
        if (!form.start && (form.end || form.url || form.note || form.duration))
          throw new Error('请补全日程时间后再保存')
        return {
          kind: choice,
          id: ids.step,
          name,
          appointment: form.start ? readActivityFields(appointmentForm, data) : undefined,
        }
      }
      case 'task':
        if (!task.trim()) throw new Error('请输入任务名称')
        return { kind: 'task', task: activity('deadline', task, date, time) }
      case 'offer':
      case 'negotiate':
      case 'delay': {
        if (time && !date) throw new Error('请选择答复日期')
        const deadline = date ? activity('deadline', '答复录用意向', date, time) : undefined
        return choice === 'offer'
          ? { kind: 'offer', id: ids.step, deadline }
          : {
              kind: 'negotiate',
              id: ids.step,
              name: choice === 'delay' ? '延期决定' : '协商待遇',
              deadline,
            }
      }
      case 'accept':
      case 'decline':
      case 'failed':
      case 'quit':
        return { kind: 'close', result: labels[choice], cancel }
    }
  }

  const base = {
    version: app.version,
    activityId: item?.id,
    editedActivity: item?.status === 'done' ? item : undefined,
  }
  let preview,
    input: Progress | undefined,
    hint = ''
  try {
    if (!closed) {
      input = {
        ...base,
        stepId: target,
        reviewNote: selected && item ? reviewNote.trim() || undefined : undefined,
        cancelFollowUps: !closing && cancel.length ? cancel : undefined,
        decision: decision(),
        resetWaiting: reset && !closing,
      }
      preview = planProgress(app, input, now.toUTC().toISO()!)
    }
  } catch (error) {
    hint =
      error instanceof ProgressError || (error instanceof Error && error.name !== 'ZodError')
        ? error.message
        : '请核对环节和日程的内容与数量'
  }

  async function submit(command: Progress) {
    if (busy) return
    try {
      if (command.decision.kind !== 'only' && formRef.current) {
        try {
          command = { ...command, decision: decision(new FormData(formRef.current)) }
        } catch (err) {
          setValidation((err as Error).message)
          return
        }
      }
      const result = await mutation.mutateAsync(command)
      notify(
        command.decision.kind === 'only'
          ? '日程已完成，后续提醒已停止'
          : result.status === 'closed'
            ? '申请已结束，可在「已结束」中查看'
            : '进度已更新 · ' + nextAction(result, Date.now()),
      )
      close()
    } catch {
      // Keep this original version for review. A stale decision must never be replayed.
    }
  }
  const next =
    preview && nextAction({ ...preview.draft, updatedAt: now.toUTC().toISO()! }, now.toMillis())
  return (
    <Modal
      open
      centered
      title={item ? '完成日程' : '推进申请'}
      width={610}
      zIndex={1500}
      closable={!busy}
      mask={{ closable: false }}
      keyboard={!busy}
      onCancel={close}
      footer={
        <div className="om-progress-footer">
          {!!(cancel.length || warnings.length) && (
            <div className="om-notice">
              {warnings.length > 0 && <span>有 {warnings.length} 项时间风险</span>}
              {cancel.length > 0 && <span>将取消 {cancel.length} 项日程</span>}
            </div>
          )}
          <Button onClick={close} disabled={busy}>
            取消
          </Button>
          {item && (
            <Button
              type={closed ? 'primary' : 'default'}
              disabled={busy}
              onClick={() => submit({ ...base, decision: { kind: 'only' } })}
            >
              仅完成日程
            </Button>
          )}
          {!closed && (
            <Button
              type="primary"
              danger={closing}
              loading={busy}
              disabled={!preview}
              onClick={() => input && submit(input)}
            >
              {closing ? '确认结束申请' : item ? '完成并更新' : '确认更新'}
            </Button>
          )}
        </div>
      }
    >
      <form
        ref={formRef}
        className="om-progress"
        onSubmit={(e) => e.preventDefault()}
        onChange={() => setValidation('')}
      >
        <div className="sc-context">
          <strong>{item?.title ?? app.company}</strong>
          <div>
            {[item && app.company, app.role, app.stage, item?.stepId && selected?.name]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        {closed ? (
          <p>申请已结束，完成此项仅停止该日程的后续提醒。</p>
        ) : (
          <>
            <strong>接下来是什么情况？</strong>
            <Radio.Group
              disabled={busy}
              className="om-decisions"
              value={choice}
              onChange={(e) => changeChoice(e.target.value)}
            >
              {choices.map((value) => (
                <Radio
                  value={value}
                  key={value}
                  disabled={value === 'wait' && !item && !target && app.stage !== '已提交'}
                >
                  {labels[value]}
                </Radio>
              ))}
            </Radio.Group>
            {!!app.steps.length && !item?.stepId && (
              <div className="sc-field">
                <label htmlFor="progress-step">本次关联的环节</label>
                <Select
                  id="progress-step"
                  value={target ?? ''}
                  onChange={(value) => {
                    setTarget(value || undefined)
                    setReviewNote('')
                    setCancel(undefined)
                    setFollow(false)
                  }}
                  options={[
                    { value: '', label: '仅关联申请' },
                    ...app.steps.map((s, i) => ({
                      value: s.id,
                      label:
                        i +
                        1 +
                        ' · ' +
                        s.name +
                        ' · ' +
                        stepLabels[s.status] +
                        (s.primary ? '（主环节）' : ''),
                    })),
                  ]}
                />
              </div>
            )}
            {(choice === 'wait' || choice === 'submit') && (
              <>
                {!selected && item && <small>将以日程名称创建主环节，记录等待结果。</small>}
                {followUps.length > 0 && (
                  <small>此环节已有跟进安排，最近一次在 {activityText(followUps[0], zone)}。</small>
                )}
                <Checkbox checked={follow} onChange={(e) => setFollow(e.target.checked)}>
                  {followDays ? followDays + ' 天后提醒我跟进' : '自定义跟进提醒'}
                  {followDay && '（' + followDay + '）'}
                </Checkbox>
                {follow && (
                  <div className="sc-wrap">
                    <Radio.Group
                      optionType="button"
                      value={followDays}
                      onChange={(e) => setFollowDays(e.target.value)}
                      options={[3, 7, 14, 0].map((value) => ({
                        value,
                        label: value ? value + ' 天' : '自定义',
                      }))}
                    />
                    {!followDays && (
                      <CalendarPicker
                        aria-label="自定义跟进日期"
                        format="yyyy-MM-dd"
                        onKeyDown={confirmPicker}
                        value={pickerValue(customDay)}
                        onChange={(v) => setCustomDay(v?.toISODate() ?? '')}
                      />
                    )}
                  </div>
                )}
              </>
            )}
            {(interview || assessment) && (
              <div className="sc-fields">
                <label className="sc-field">
                  新环节名称
                  <Input
                    aria-label="新环节名称"
                    maxLength={200}
                    placeholder={interview ? '如业务一面' : '如在线笔试'}
                    value={appointmentForm.title}
                    onChange={(e) => (interview ? setRound : setAssessmentName)(e.target.value)}
                  />
                </label>
                <small>时间待定时可留空，只记录环节。填写时间后一起创建日程。</small>
                <ActivityFields
                  key={choice}
                  mode={interview ? 'interview' : 'assessment'}
                  user={user}
                  form={appointmentForm}
                  update={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
                  slot={candidate && check.slot(candidate, app.id, now.toMillis())}
                  warnings={warnings}
                />
              </div>
            )}
            {(offer || choice === 'task') && (
              <>
                {!offer && (
                  <Input
                    aria-label="新任务名称"
                    placeholder="任务名称，如补交成绩单"
                    maxLength={200}
                    value={task}
                    onChange={(e) => setTask(e.target.value)}
                  />
                )}
                <div className="sc-field">
                  <span>
                    {offer ? '答复期限（选填）' : '截止日期（时间选填）'} · {zoneLabel(zone)}
                  </span>
                  <div className="sc-columns">
                    <CalendarPicker
                      aria-label="后续日期"
                      value={pickerValue(date)}
                      format="yyyy-MM-dd"
                      onKeyDown={confirmPicker}
                      onChange={(v) => setDate(v?.toISODate() ?? '')}
                    />
                    <CalendarPicker.TimePicker
                      aria-label="后续时间"
                      format="HH:mm"
                      value={time ? pickerValue('2000-01-01T' + time) : null}
                      needConfirm={false}
                      showNow={false}
                      onChange={(v) => setTime(v?.toFormat('HH:mm') ?? '')}
                    />
                  </div>
                </div>
                {date && (
                  <small>
                    {time ? '提前 1 天和 2 小时提醒' : '仅日期任务在当天 09:00 提醒'}
                    ，日程过期后停止提醒。
                  </small>
                )}
              </>
            )}
            {item && selected && (
              <Input.TextArea
                aria-label="环节复盘"
                placeholder="追加复盘，如面试题、反馈或下次要准备的内容（选填）"
                rows={2}
                maxLength={Math.max(0, 10000 - selected.note.length - 1)}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
              />
            )}
            <PendingReview items={cancellable} zone={zone} cancel={cancel} change={setCancel} />
            {!!app.waiting && !closing && (
              <Checkbox checked={reset} onChange={(e) => setReset(e.target.checked)}>
                清除手动下一步「{app.waiting}」，恢复自动推导
              </Checkbox>
            )}
            {preview && (
              <div className="om-review">
                <strong>确认后将保存</strong>
                {preview.changes.map((line) => (
                  <div key={line}>{line}</div>
                ))}
                {next && (
                  <div>
                    <Tag color="cyan" variant="filled">
                      下一步
                    </Tag>
                    {next}
                  </div>
                )}
              </div>
            )}
            {hint && <small>{hint}</small>}
          </>
        )}
        {validation && <Alert title={validation} type="error" showIcon />}
        {mutation.error && <Alert type="error" title={messageOf(mutation.error)} showIcon />}
      </form>
    </Modal>
  )
}
