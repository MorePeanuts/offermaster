import { ProgressDialog } from '../applications/progress'
import { primaryStep, stepLabels } from '@offermaster/domain'
import { useMemo, useState } from 'react'
import { Alert, Button, Modal, Select } from 'antd'
import { CalendarPlus, Check, ExternalLink } from 'lucide-react'
import type { Activity } from '@offermaster/contracts'
import type { EditorProps } from '../props'
import { buildActivity, defaultReminders, formValues, type FormState } from './form'
import { conflictChecker, entriesOf, replaceActivity } from './logic'
import { downloadEvent } from './ical'
import { ActivityFields, readActivityFields } from './ActivityFields'

export function ActivityEditor(props: EditorProps) {
  const { app, activity, date, user, save, close } = props
  const [form, setForm] = useState<FormState>(() => {
    const draft = formValues(user.timezone, activity, date)
    if (activity) return draft
    const kind = props.suggestedKind ?? draft.kind
    return {
      ...draft,
      stepId: primaryStep(app)?.id,
      kind,
      reminders: defaultReminders[kind],
      title: props.suggestedKind
        ? (kind === 'deadline'
            ? '答复录用意向'
            : app.step || (kind === 'window' ? '在线测评' : '面试')
          ).slice(0, 200)
        : '',
    }
  })
  const [completing, setCompleting] = useState<Activity>()
  const [owner, setOwner] = useState(app.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const conflicts = useMemo(
    () => conflictChecker(entriesOf(props.apps), user.timezone),
    [props.apps, user.timezone],
  )
  const current = owner === app.id ? app : props.apps.find((a) => a.id === owner)

  function update(patch: Partial<typeof form>) {
    setError('')
    setForm((prev) => ({ ...prev, ...patch }))
  }

  let warnings: string[] = []
  let slot
  try {
    const draft = buildActivity(form)
    warnings = conflicts(draft, owner)
    slot = conflicts.slot(draft, owner, Date.now())
  } catch {
    /* Incomplete date or time. */
  }
  async function submit(element: HTMLFormElement) {
    if (!current) return setError('关联申请已不存在，请重新选择')

    let preview: Activity
    try {
      preview = readActivityFields(form, new FormData(element))
    } catch (err) {
      return setError((err as Error).message)
    }
    if (activity?.status === 'pending' && preview.status === 'done') return setCompleting(preview)
    setBusy(true)
    try {
      const label = activity ? '编辑日程' : '新增日程'
      await save(
        replaceActivity(current, preview),
        current,
        (label + ' · ' + preview.title).slice(0, 200),
      )
      props.notify('日程已保存')
      close()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal
      centered
      title={activity ? '编辑日程' : '新增日程'}
      open
      onCancel={close}
      width={620}
      zIndex={1300}
      mask={{ closable: false }}
      closable={!busy}
      keyboard={!busy}
      footer={null}
    >
      {completing && (
        <ProgressDialog
          app={app}
          item={completing}
          apps={props.apps}
          user={user}
          close={() => setCompleting(undefined)}
          notify={(message) => {
            props.notify(message)
            close()
          }}
        />
      )}
      <form
        className="sc-editor"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void submit(e.currentTarget)
        }}
      >
        <div className="sc-fields">
          {activity ? (
            <div className="sc-context">
              {app.company} · {app.role || app.plan || app.type}
            </div>
          ) : (
            <div className="sc-field">
              <label htmlFor="sc-app">关联申请</label>
              <Select
                id="sc-app"
                showSearch={{ optionFilterProp: 'label' }}
                value={owner}
                onChange={(id) => {
                  setOwner(id)
                  update({
                    stepId: props.apps.find((a) => a.id === id)?.steps.find((s) => s.primary)?.id,
                  })
                }}
                options={props.apps.map((a) => ({
                  value: a.id,
                  label: [a.company, a.role, a.batch, a.plan, a.status === 'closed' ? '已结束' : '']
                    .filter(Boolean)
                    .join(' · '),
                }))}
              />
            </div>
          )}
          {!!current?.steps.length && (
            <div className="sc-field">
              <label htmlFor="sc-step">关联环节</label>
              <Select
                id="sc-step"
                value={form.stepId ?? ''}
                onChange={(id) => update({ stepId: id || undefined })}
                options={[
                  { value: '', label: '仅关联申请' },
                  ...current.steps.map((s, i) => ({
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

          <ActivityFields form={form} update={update} user={user} warnings={warnings} slot={slot} />
        </div>
        <div className="sc-split sc-footer">
          {error && <Alert type="error" showIcon title={error} />}
          <div className="sc-wrap">
            {activity && (
              <Button
                htmlType="button"
                type="link"
                onClick={() => downloadEvent(activity, app.company)}
              >
                <CalendarPlus size={15} />
                导出日历文件
              </Button>
            )}
            {activity && /^https?:\/\//i.test(activity.url) && (
              <Button
                type="link"
                className="sc-link"
                href={activity.url}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} />
                打开链接
              </Button>
            )}
          </div>
          <div className="sc-wrap">
            <Button htmlType="button" onClick={close} disabled={busy}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" disabled={busy}>
              <Check size={16} />
              保存日程
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
