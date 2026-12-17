import { useState } from 'react'
import { Alert, Button, Collapse, Select, Tag } from 'antd'
import { CalendarPlus } from 'lucide-react'
import type { Activity, Application, Profile, Stage, Step } from '@offermaster/contracts'
import { ActivityFields, readActivityFields } from '../schedule/ActivityFields'
import { buildActivity, defaultReminders, formValues, type FormState } from '../schedule/form'
import { activityText, conflictChecker, entriesOf, statusLabels } from '../schedule/logic'

interface Props {
  app?: Application
  apps: Application[]
  user: Profile
  name: string
  stage: Stage
  step?: Step
  status?: Step['status']
}

interface Row {
  form: FormState
  original?: Activity
  followName: boolean
  dirty?: boolean
}

export function useStepSchedules({ app, apps, user, name, stage, step, status }: Props) {
  const zone = user.timezone
  function row(item: Activity): Row {
    return {
      original: item,
      form: formValues(zone, item),
      followName: !!status && item.status === 'pending' && item.title === step?.name,
    }
  }
  const [rows, setRows] = useState<Row[]>(() =>
    step && app ? app.activities.filter((a) => a.stepId === step.id).map(row) : [],
  )
  const [expanded, setExpanded] = useState<string[]>([])
  const [error, setError] = useState('')
  const existing = app?.activities ?? []
  const available = existing.filter((a) => !a.stepId && !rows.some((r) => r.form.id === a.id))
  const suggested = name.trim().slice(0, 200)
  const forms = rows.map((r) =>
    r.followName ? { ...r.form, title: suggested || r.form.title } : r.form,
  )
  const changedStatus = status && step && step.status !== status
  const pending = forms.filter((f) => f.status === 'pending')
  const finish = changedStatus && status !== 'active' && pending.length > 0
  const stop = status === 'cancelled' || status === 'failed'

  function add() {
    const kind = stage === '测评 / 材料' ? 'window' : stage === '面试 / 沟通' ? 'event' : 'deadline'
    const form: FormState = { ...formValues(zone), kind, reminders: defaultReminders[kind] }
    setRows([...rows, { form, followName: true }])
    setExpanded([...expanded, form.id])
    setError('')
  }
  function patch(id: string, value: Partial<FormState>) {
    setRows((prev) =>
      prev.map((r) =>
        r.form.id === id
          ? {
              ...r,
              form: { ...r.form, ...value },
              dirty: true,
              followName: r.followName && value.title === undefined,
            }
          : r,
      ),
    )
    setError('')
  }
  function detach(id: string) {
    setRows(rows.filter((r) => r.form.id !== id))
    setExpanded(expanded.filter((key) => key !== id))
    setError('')
  }

  // Keep the original instants (including seconds and DST offsets) on unrelated edits.
  function resolve(index: number, data?: FormData) {
    const form = forms[index]
    const { original } = rows[index]
    if (
      original &&
      form === rows[index].form &&
      !rows[index].dirty &&
      !data?.get(form.id + '-customMinutes') &&
      !data?.get(form.id + '-duration')
    )
      return original
    const result = data ? readActivityFields(form, data) : buildActivity(form)
    if (original && original.dateOnly === form.dateOnly && original.timezone === form.timezone) {
      const source = formValues(zone, original)
      if (form.start === source.start && form.startOffset === source.startOffset)
        result.start = original.start
      if (result.end && form.end === source.end && form.endOffset === source.endOffset)
        result.end = original.end
    }
    return result
  }

  function merge(items: Activity[]) {
    const updates = new Map(items.map((item) => [item.id, item]))
    const values = existing.map((a) => {
      const replacement = updates.get(a.id)
      if (replacement) {
        updates.delete(a.id)
        return replacement
      }
      return step && a.stepId === step.id ? { ...a, stepId: undefined } : a
    })
    return [...values, ...updates.values()]
  }

  function collect(element: HTMLFormElement, stepId?: string) {
    const data = new FormData(element)
    const items: Activity[] = []
    for (const [index, form] of forms.entries()) {
      try {
        items.push({ ...resolve(index, data), stepId: rows[index].original?.stepId ?? stepId })
      } catch (err) {
        setExpanded([...new Set([...expanded, form.id])])
        setError('日程 ' + (index + 1) + ' · ' + (err as Error).message)
        return
      }
    }
    setError('')
    return merge(items)
  }

  const previews = forms.map((_, index) => {
    try {
      return resolve(index)
    } catch {
      return undefined
    }
  })
  const records = merge(previews.filter((a): a is Activity => !!a))
  const owner = app?.id ?? ''
  const conflicts = expanded.length
    ? conflictChecker(
        [
          ...entriesOf(apps.filter((a) => a.id !== owner)),
          ...records.map((item) => ({ app: app ?? { id: owner, company: '当前申请' }, item })),
        ],
        zone,
      )
    : undefined
  const detached = existing.filter(
    (a) => step && a.stepId === step.id && !rows.some((r) => r.form.id === a.id),
  )
  const switching = !status && step && (name.trim() !== step.name || stage !== step.stage)
  const fields = (
    <section className="om-linked" aria-label="关联日程">
      <div className="om-inline">
        <strong className="om-info">关联日程{rows.length > 0 && ' · ' + rows.length}</strong>
        <Button
          type="link"
          icon={<CalendarPlus size={15} />}
          onClick={add}
          disabled={records.length >= 100}
        >
          添加日程
        </Button>
      </div>
      {switching && (
        <small>
          已关联「{step.name}」的日程保留原归属。新增日程将关联
          {name.trim() ? '「' + name.trim() + '」' : '当前申请'}。
        </small>
      )}
      {available.length > 0 && (status || name.trim()) && (
        <Select
          aria-label="关联已有日程"
          value={null}
          placeholder="关联已有日程"
          onChange={(id: string) => {
            const item = available.find((a) => a.id === id)
            if (item) setRows([...rows, row(item)])
          }}
          options={available.map((a) => ({
            value: a.id,
            label: activityText(a, zone) + ' · ' + a.title + ' · ' + statusLabels[a.status],
          }))}
        />
      )}
      {finish && (
        <div className="sc-context">
          此环节还有 {pending.length} 项待办，未调整的日程继续提醒。
          <Button
            type="link"
            onClick={() => {
              for (const f of pending) patch(f.id, { status: stop ? 'cancelled' : 'done' })
            }}
          >
            {stop ? '一并取消待办' : '一并完成待办'}
          </Button>
        </div>
      )}
      {rows.length > 0 && (
        <Collapse
          size="small"
          activeKey={expanded}
          onChange={setExpanded}
          items={rows.map((r, i) => {
            const form = forms[i]
            const preview = previews[i]
            return {
              key: form.id,
              label: (
                <div className="om-schedule-heading">
                  <strong>
                    {switching && r.original?.stepId && <Tag>{step.name}</Tag>}
                    {form.title || '新日程'}
                  </strong>
                  <small>{preview ? activityText(preview, zone) : '请补全时间'}</small>
                </div>
              ),
              extra: (
                <Tag variant="filled" color={form.status === 'pending' ? 'cyan' : undefined}>
                  {statusLabels[form.status]}
                </Tag>
              ),
              children: (
                <div className="sc-editor sc-fields">
                  <ActivityFields
                    form={form}
                    user={user}
                    update={(value) => patch(form.id, value)}
                    warnings={preview && conflicts ? conflicts(preview, owner) : []}
                    slot={preview && conflicts?.slot(preview, owner, Date.now())}
                  />
                  <Button type="link" danger onClick={() => detach(form.id)}>
                    {r.original ? '解除关联' : '移除新日程'}
                  </Button>
                </div>
              ),
            }
          })}
        />
      )}
      {detached.length > 0 && (
        <small>
          已解除 {detached.length} 项关联，原日程和提醒仍保留在申请下。
          <Button type="link" onClick={() => setRows([...rows, ...detached.map(row)])}>
            重新关联
          </Button>
        </small>
      )}
      {!!rows.length && <small>日程将在保存时一起更新。已完成或取消的日程停止提醒。</small>}
    </section>
  )
  return { fields, collect, error: error && <Alert type="error" showIcon title={error} /> }
}
