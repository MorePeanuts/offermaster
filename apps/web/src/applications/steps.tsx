import { useState } from 'react'
import { Alert, Button, Checkbox, Input, Select, Tag, Timeline } from 'antd'
import { DateTime } from 'luxon'
import {
  stages,
  stepStatuses,
  type Application,
  type Draft,
  type Profile,
  type Step,
} from '@offermaster/contracts'
import { removeStep, putStep, stepLabels, stepOptions } from '@offermaster/domain'
import { options, Suggestions } from '../controls'

import { activityText, statusLabels } from '../schedule/logic'
import { useStepSchedules } from './step-schedules'

export function StepTimeline({
  app,
  zone,
  edit,
  remove,
}: {
  app: Application
  zone: string
  edit: (step?: Step) => void
  remove: (step: Step) => void
}) {
  const closed = app.status === 'closed'
  return (
    <section className="om-section">
      <div className="om-inline">
        <strong className="om-info">申请环节</strong>
        {!closed && (
          <Button type="link" onClick={() => edit()}>
            添加环节
          </Button>
        )}
      </div>
      {app.steps.length === 0 ? (
        <p>还没有环节。可按需记录笔试、面试等不同轮次。</p>
      ) : (
        <Timeline
          className="om-steps"
          items={app.steps.map((s, index) => {
            const related = app.activities.filter((a) => a.stepId === s.id)
            const count = related.filter((a) => a.status === 'pending').length
            return {
              key: s.id,
              color:
                s.status === 'failed'
                  ? 'red'
                  : s.status === 'passed'
                    ? 'green'
                    : s.primary
                      ? '#087b66'
                      : 'gray',
              content: (
                <div>
                  <div className="om-inline">
                    <strong className="om-info">
                      {index + 1} · {s.name}
                    </strong>
                    {s.primary && (
                      <Tag color="cyan" variant="filled">
                        主环节
                      </Tag>
                    )}
                    <Tag variant="filled">{stepLabels[s.status]}</Tag>
                    {!closed && (
                      <Button type="link" aria-label={'编辑环节 ' + s.name} onClick={() => edit(s)}>
                        修改
                      </Button>
                    )}
                    {!closed && (
                      <Button
                        type="link"
                        danger
                        aria-label={'删除环节 ' + s.name}
                        onClick={() => remove(s)}
                      >
                        删除
                      </Button>
                    )}
                  </div>
                  <small>
                    {s.stage} · {DateTime.fromISO(s.updatedAt, { zone }).toFormat('yyyy/M/d HH:mm')}{' '}
                    更新
                    {related.length > 0 && ' · ' + count + ' / ' + related.length + ' 项待办'}
                  </small>
                  {s.note && <p>{s.note}</p>}
                </div>
              ),
            }
          })}
        />
      )}
    </section>
  )
}

interface Props {
  app: Application
  step?: Step
  user: Profile
  apps: Application[]
  submit: (draft: Draft, label: string) => void
  cancel: () => void
  busy: boolean
}
export function StepEditor({ app, step, user, apps, submit, cancel, busy }: Props) {
  const [name, setName] = useState(step?.name ?? '')
  const [stage, setStage] = useState(step?.stage ?? app.stage)
  const [status, setStatus] = useState<Step['status']>(step?.status ?? 'active')
  const [primary, setPrimary] = useState(step?.primary ?? !app.step)
  const [note, setNote] = useState(step?.note ?? '')
  const [id] = useState(() => step?.id ?? crypto.randomUUID())
  const schedules = useStepSchedules({ apps, app, user, name, stage, status, step })
  function save(element: HTMLFormElement) {
    if (!name.trim() || busy) return
    const now = new Date().toISOString()
    const value: Step = {
      id,
      recordedAt: step?.recordedAt ?? now,
      updatedAt: now,
      primary,
      stage,
      name: name.trim(),
      status,
      note: note.trim(),
    }
    const activities = schedules.collect(element, id)
    if (!activities) return
    const label = (step ? '修改环节' : '添加环节') + ' · ' + value.name + ' · ' + stepLabels[status]
    submit(putStep({ ...app, activities }, value), label.slice(0, 200))
  }
  return (
    <form
      className="om-editor"
      onSubmit={(e) => {
        e.preventDefault()
        save(e.currentTarget)
      }}
    >
      <div className="om-form-grid">
        <label>
          所属阶段
          <Select
            aria-label="所属阶段"
            options={options(stages)}
            value={stage}
            onChange={setStage}
          />
        </label>
        <label>
          环节状态
          <Select
            aria-label="环节状态"
            options={stepStatuses.map((value) => ({ value, label: stepLabels[value] }))}
            value={status}
            onChange={setStatus}
          />
        </label>
        <label className="om-wide">
          环节名称
          <Suggestions
            label="环节名称"
            value={name}
            onChange={setName}
            choices={stepOptions(apps, { ...app, stage })}
            placeholder="例如 技术二面"
          />
        </label>
        <label className="om-wide">
          环节备注
          <Input.TextArea
            rows={3}
            maxLength={10000}
            placeholder="记录面试复盘、反馈或其他信息"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>
      <div>
        <Checkbox checked={primary} onChange={(e) => setPrimary(e.target.checked)}>
          设为主环节
        </Checkbox>
        <p>
          {primary
            ? '看板将显示此环节及所属阶段，其他环节和日程保留。'
            : '可以并行跟踪此环节，看板所在阶段不变。'}
        </p>
      </div>
      {schedules.fields}
      <div className="om-submit">
        {schedules.error}
        <Button onClick={cancel} disabled={busy}>
          取消
        </Button>
        <Button type="primary" htmlType="submit" loading={busy} disabled={!name.trim()}>
          保存环节
        </Button>
      </div>
    </form>
  )
}

export function DeleteStep({
  app,
  step,
  zone,
  submit,
  cancel,
  busy,
}: Pick<Props, 'app' | 'busy' | 'submit' | 'cancel'> & { step: Step; zone: string }) {
  const items = app.activities.filter((a) => a.stepId === step.id)
  const others = app.steps.filter((s) => s.id !== step.id)
  const [transfer, setTransfer] = useState('')
  const [cancelled, setCancelled] = useState<string[]>([])
  return (
    <div className="om-editor">
      <h3>删除「{step.name}」？</h3>
      {step.primary && (
        <Alert
          type="warning"
          showIcon
          title={'将清空主环节，看板仍停留在「' + app.stage + '」。'}
        />
      )}
      {items.length > 0 && (
        <>
          <label>
            关联的 {items.length} 项日程
            <Select
              aria-label="日程去向"
              value={transfer}
              onChange={setTransfer}
              options={[
                { value: '', label: '保留在当前申请下' },
                ...others.map((s) => ({
                  value: s.id,
                  label: '转到 ' + (app.steps.indexOf(s) + 1) + ' · ' + s.name,
                })),
              ]}
            />
          </label>
          <div>
            <p>仅勾选要取消的待办。其余日程和提醒保持不变。</p>
            {items.map((a) =>
              a.status === 'pending' ? (
                <Checkbox
                  className="om-cancel"
                  key={a.id}
                  checked={cancelled.includes(a.id)}
                  onChange={(e) =>
                    setCancelled(
                      e.target.checked
                        ? [...cancelled, a.id]
                        : cancelled.filter((key) => key !== a.id),
                    )
                  }
                >
                  {activityText(a, zone)} · {a.title}
                </Checkbox>
              ) : (
                <p key={a.id}>
                  {statusLabels[a.status]} · {a.title}
                </p>
              ),
            )}
          </div>
        </>
      )}
      <p>删除后可在申请详情的「进度记录」中恢复。</p>
      <div className="om-submit">
        <Button onClick={cancel} disabled={busy}>
          返回
        </Button>
        <Button
          type="primary"
          danger
          loading={busy}
          onClick={() =>
            submit(
              removeStep(app, step.id, new Set(cancelled), transfer),
              ('删除环节 · ' + step.name).slice(0, 200),
            )
          }
        >
          确认删除环节
        </Button>
      </div>
    </div>
  )
}
