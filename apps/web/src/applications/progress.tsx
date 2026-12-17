import { useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Radio, Select, Tag } from 'antd'
import { DateTime } from 'luxon'
import type { Activity, Application, Progress } from '@offermaster/contracts'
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
import { activityText } from '../schedule/logic'
import { zoneLabel } from '../schedule/dates'

interface Props {
  app: Application
  item?: Activity
  zone: string
  close: () => void
  notify: (message: string) => void
}

const choices = [
  ['wait', '等待结果'],
  ['interview', '收到下一轮面试邀请'],
  ['task', '还有任务要处理'],
  ['offer', '收到 Offer'],
  ['failed', '未通过'],
  ['quit', '主动退出'],
] as const
type Choice = (typeof choices)[number][0]

export function ProgressDialog({ app, item, zone, close, notify }: Props) {
  const current = primaryStep(app)
  const [target, setTarget] = useState(
    item?.stepId ?? (!item || app.steps.length === 1 ? current?.id : undefined),
  )
  const [choice, setChoice] = useState<Choice>(
    !item && (!target || current?.status === 'waiting') ? 'interview' : 'wait',
  )
  const [round, setRound] = useState('')
  const [task, setTask] = useState('')
  const [follow, setFollow] = useState(false)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [cancel, setCancel] = useState<string[]>([])
  const [reset, setReset] = useState(false)
  const [ids] = useState(() => ({ step: crypto.randomUUID(), activity: crypto.randomUUID() }))
  const mutation = useWorkspaceMutation((input: Progress) => api.progress(app.id, input))
  const busy = mutation.isPending
  const closed = app.status === 'closed'
  const closing = choice === 'failed' || choice === 'quit'
  const pending = upcoming(app).filter((a) => a.id !== item?.id)
  const followUps = pending.filter((a) => target && a.stepId === target && a.kind === 'followup')
  const cancellable = closing
    ? pending
    : choice === 'interview' || choice === 'offer'
      ? followUps
      : []
  const now = DateTime.now().setZone(zone)
  const followDay = now.plus({ days: 7 }).toISODate()!
  const selected = app.steps.find((s) => s.id === target)
  const interview = choice === 'interview'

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

  function decision(): Progress['decision'] {
    switch (choice) {
      case 'wait':
        return {
          kind: 'wait',
          newId: ids.step,
          followUp: follow ? activity('followup', '跟进申请进展', followDay) : undefined,
        }
      case 'interview':
        if (!round.trim()) throw new Error('请输入新环节名称')
        if (!!date !== !!time) throw new Error('请同时填写面试日期和时间，或都留空')
        return {
          kind: 'interview',
          name: round.trim(),
          id: ids.step,
          appointment: date ? activity('event', round, date, time) : undefined,
        }
      case 'task':
        if (!task.trim()) throw new Error('请输入任务名称')
        return { kind: 'task', task: activity('deadline', task, date, time) }
      case 'offer':
        return { kind: 'offer', id: ids.step }
      case 'failed':
      case 'quit':
        return { kind: 'close', result: choice === 'failed' ? '未通过' : '主动退出', cancel }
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
      width={540}
      zIndex={1500}
      closable={!busy}
      mask={{ closable: false }}
      keyboard={!busy}
      onCancel={close}
      footer={
        <div className="om-progress-footer">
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
      <div className="om-progress">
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
              onChange={(e) => {
                setChoice(e.target.value)
                setDate('')
                setTime('')
                setCancel([])
                mutation.reset()
              }}
            >
              {choices.map(([value, label]) => (
                <Radio value={value} key={value} disabled={value === 'wait' && !item && !target}>
                  {label}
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
                    setCancel([])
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
            {choice === 'wait' && (
              <>
                {!selected && item && <small>将以日程名称创建主环节，记录等待结果。</small>}
                {followUps.length > 0 && (
                  <small>此环节已有跟进安排，最近一次在 {activityText(followUps[0], zone)}。</small>
                )}
                <Checkbox checked={follow} onChange={(e) => setFollow(e.target.checked)}>
                  7 天后提醒我跟进（{followDay}）
                </Checkbox>
              </>
            )}
            {(interview || choice === 'task') && (
              <>
                <Input
                  aria-label={interview ? '新环节名称' : '新任务名称'}
                  placeholder={interview ? '新环节名称，如技术二面' : '任务名称，如补交成绩单'}
                  maxLength={200}
                  value={interview ? round : task}
                  onChange={(e) => (interview ? setRound(e.target.value) : setTask(e.target.value))}
                />
                <div className="sc-field">
                  <span>
                    {interview ? '面试时间（待定可留空）' : '截止日期（时间选填）'} ·{' '}
                    {zoneLabel(zone)}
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
                    {time
                      ? interview
                        ? '提前 1 天、1 小时和 10 分钟提醒'
                        : '提前 1 天和 2 小时提醒'
                      : '仅日期任务在当天 09:00 提醒'}
                    ，日程过期后停止提醒。
                  </small>
                )}
              </>
            )}
            {cancellable.length > 0 && (
              <div className="sc-field">
                <strong>勾选要取消的日程，未选项继续提醒</strong>
                {cancellable.map((a) => (
                  <Checkbox
                    key={a.id}
                    checked={cancel.includes(a.id)}
                    onChange={(e) =>
                      setCancel(
                        e.target.checked ? [...cancel, a.id] : cancel.filter((id) => id !== a.id),
                      )
                    }
                  >
                    {activityText(a, zone)} · {a.title}
                  </Checkbox>
                ))}
              </div>
            )}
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
        {mutation.error && <Alert type="error" title={messageOf(mutation.error)} showIcon />}
      </div>
    </Modal>
  )
}
