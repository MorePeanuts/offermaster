import { targetMs } from '@offermaster/domain'
import { useMemo, useState } from 'react'
import { Modal, Select } from 'antd'
import { AlarmClock, CalendarPlus, Check, ExternalLink, Plus, TriangleAlert } from 'lucide-react'
import type { Activity } from '@offermaster/contracts'
import type { EditorProps } from '../props'
import { candidates, timezoneChoices, zoneLabel } from './dates'
import { buildActivity, defaultReminders, formValues, offsetLabel } from './form'
import {
  conflictChecker,
  entriesOf,
  kindLabels,
  replaceActivity,
  statusLabels,
  activityText,
} from './logic'
import { downloadEvent } from './ical'

const hints = {
  event: '如技术二面、线下面谈',
  window: '如在线测评、限时笔试',
  deadline: '如确认出席、补交材料',
  followup: '如询问面试结果',
}

function ReminderPicker({ selected, set }: { selected: number[]; set: (next: number[]) => void }) {
  const [extra, setExtra] = useState('')
  const choices = [...new Set([1440, 120, 60, 30, 10, 0, ...selected])].sort((a, b) => b - a)
  function toggle(n: number) {
    set(
      selected.includes(n)
        ? selected.filter((value) => value !== n)
        : [...selected, n].sort((a, b) => b - a),
    )
  }
  const minutes = Number(extra)
  const valid = extra !== '' && Number.isInteger(minutes) && minutes >= 0 && minutes <= 10080
  function addExtra() {
    if (valid && !selected.includes(minutes) && selected.length < 10) {
      toggle(minutes)
      setExtra('')
    }
  }
  return (
    <div className="sc-wrap">
      {choices.map((n) => (
        <button
          type="button"
          key={n}
          className="sc-choice"
          aria-pressed={selected.includes(n)}
          disabled={!selected.includes(n) && selected.length >= 10}
          onClick={() => toggle(n)}
        >
          {offsetLabel(n)}
        </button>
      ))}
      <div className="sc-custom">
        <input
          className="sc-input"
          type="number"
          min="0"
          max="10080"
          value={extra}
          name="customMinutes"
          aria-label="自定义提前分钟数"
          placeholder="分钟"
          onChange={(e) => setExtra(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addExtra()
            }
          }}
        />
        <button
          type="button"
          className="sc-choice"
          disabled={!valid || selected.includes(minutes) || selected.length >= 10}
          aria-label="添加自定义提醒"
          onClick={addExtra}
        >
          <Plus size={14} />
        </button>
      </div>
    </div>
  )
}

export function ActivityEditor(props: EditorProps) {
  const { app, activity, date, user, save, close } = props
  const [form, setForm] = useState(() => formValues(user.timezone, activity, date))
  const [owner, setOwner] = useState(app.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const zones = useMemo(
    () =>
      timezoneChoices(form.timezone).map((z) => ({
        value: z,
        label: zoneLabel(z) === z ? z : zoneLabel(z) + ' · ' + z,
      })),
    [form.timezone],
  )
  const conflicts = useMemo(
    () => conflictChecker(entriesOf(props.apps), user.timezone),
    [props.apps, user.timezone],
  )
  const { kind, timezone, dateOnly } = form
  const windowed = kind === 'window'
  const showEnd = windowed || (kind === 'event' && !dateOnly)
  const current = owner === app.id ? app : props.apps.find((a) => a.id === owner)

  function update(patch: Partial<typeof form>) {
    setError('')
    setForm((prev) => ({ ...prev, ...patch }))
  }
  function precision(checked: boolean) {
    const convert = (s: string) => (!s ? '' : checked ? s.slice(0, 10) : s.slice(0, 10) + 'T09:00')
    update({
      dateOnly: checked,
      start: convert(form.start),
      end: convert(form.end),
      startOffset: undefined,
      endOffset: undefined,
    })
  }

  function timeInput(field: 'start' | 'end', label: string) {
    const offset = field === 'start' ? 'startOffset' : 'endOffset'
    const options = dateOnly ? [] : candidates(form[field], timezone)
    return (
      <div className="sc-field">
        <label>
          {label}
          <input
            className="sc-input"
            value={form[field]}
            type={dateOnly ? 'date' : 'datetime-local'}
            required={field === 'start' || windowed}
            onChange={(e) => update({ [field]: e.target.value, [offset]: undefined })}
          />
        </label>
        {options.length > 1 && (
          <select
            className="sc-input"
            aria-label={label + '的 UTC 偏移'}
            required
            value={form[offset] ?? ''}
            onChange={(e) =>
              update({ [offset]: e.target.value ? Number(e.target.value) : undefined })
            }
          >
            <option value="">选择夏令时偏移</option>
            {options.map((option) => (
              <option key={option.offset} value={option.offset}>
                UTC{option.toFormat('ZZ')}
              </option>
            ))}
          </select>
        )}
      </div>
    )
  }

  let preview: Activity | undefined,
    invalid = ''
  try {
    preview = buildActivity(form)
  } catch (err) {
    invalid = (err as Error).message
  }
  const warnings = preview ? conflicts(preview, owner) : []

  async function submit(element: HTMLFormElement) {
    if (!current) return setError('关联申请已不存在，请重新选择')
    if (!preview) return setError(invalid)
    if (!preview.title) return setError('请填写日程名称')
    // Pressing Save directly after typing a custom offset should not discard the reminder.
    const custom = new FormData(element).get('customMinutes')
    if (custom && !preview.reminders.includes(Number(custom))) {
      if (preview.reminders.length >= 10) return setError('单个日程最多设置 10 个提前提醒')
      preview = { ...preview, reminders: [...preview.reminders, Number(custom)] }
    }
    if (preview.url && !/^https?:\/\//i.test(preview.url))
      return setError('链接需以 https:// 或 http:// 开头')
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
  const targetDescription = windowed
    ? form.duration && !dateOnly
      ? '最晚开始'
      : '窗口截止'
    : kind === 'event'
      ? '场次开始'
      : kindLabels[kind]
  return (
    <Modal
      title={activity ? '编辑日程' : '新增日程'}
      open
      onCancel={close}
      width={620}
      zIndex={1300}
      mask={{ closable: false }}
      closable={!busy}
      keyboard={!busy}
      footer={null}
      className="sc-modal"
    >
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
                onChange={setOwner}
                options={props.apps.map((a) => ({
                  value: a.id,
                  label: [a.company, a.role, a.batch, a.plan, a.status === 'closed' ? '已结束' : '']
                    .filter(Boolean)
                    .join(' · '),
                }))}
              />
            </div>
          )}
          <div className="sc-tabs">
            {(Object.keys(kindLabels) as Activity['kind'][]).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={k === kind}
                onClick={() => {
                  if (k !== kind)
                    update({
                      kind: k,
                      reminders: defaultReminders[k],
                      remindOnOpen: k === 'window',
                    })
                }}
              >
                {kindLabels[k]}
              </button>
            ))}
          </div>
          <div className="sc-columns sc-name">
            <label className="sc-field">
              日程名称
              <input
                className="sc-input"
                required
                maxLength={200}
                value={form.title}
                placeholder={hints[kind]}
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <label className="sc-field">
              状态
              <select
                className="sc-input"
                value={form.status}
                onChange={(e) => update({ status: e.target.value as Activity['status'] })}
              >
                {Object.entries(statusLabels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="sc-split">
            <label className="sc-tick">
              <input
                type="checkbox"
                checked={dateOnly}
                onChange={(e) => precision(e.target.checked)}
              />
              仅日期
            </label>
            <Select
              aria-label="日程时区"
              className="sc-zone"
              showSearch={{ optionFilterProp: 'label' }}
              value={timezone}
              onChange={(value) =>
                update({ timezone: value, startOffset: undefined, endOffset: undefined })
              }
              options={zones}
            />
          </div>
          <div className={showEnd ? 'sc-columns' : ''}>
            {timeInput(
              'start',
              windowed
                ? '窗口开放'
                : kind === 'event'
                  ? '开始时间'
                  : kind === 'deadline'
                    ? '截止时间'
                    : '跟进时间',
            )}
            {showEnd && timeInput('end', windowed ? '窗口截止' : '结束时间（选填）')}
          </div>
          {windowed && !dateOnly && (
            <label className="sc-field">
              作答时长（分钟，选填）
              <input
                type="number"
                min="1"
                max="10080"
                className="sc-input"
                placeholder="要求截止前交卷时填写，仅须登录请留空"
                value={form.duration}
                onChange={(e) => update({ duration: e.target.value })}
              />
            </label>
          )}
          {preview && ((preview.duration && windowed) || timezone !== user.timezone) && (
            <div className="sc-context">
              {zoneLabel(timezone)} {activityText(preview, timezone)}
              {!dateOnly &&
                timezone !== user.timezone &&
                ' · ' + zoneLabel(user.timezone) + ' ' + activityText(preview, user.timezone)}
            </div>
          )}
          {warnings.map((w, i) => (
            <div className="sc-warn" key={i}>
              <TriangleAlert size={15} />
              {w}
            </div>
          ))}
          {form.status === 'pending' ? (
            <>
              <div className="sc-split">
                <strong className="sc-wrap">
                  <AlarmClock size={16} />
                  提醒 · {targetDescription}
                </strong>
                {windowed && (
                  <label className="sc-tick">
                    <input
                      type="checkbox"
                      checked={!!form.remindOnOpen}
                      onChange={(e) => update({ remindOnOpen: e.target.checked })}
                    />
                    开放时提醒
                  </label>
                )}
              </div>
              <ReminderPicker
                key={kind}
                selected={form.reminders}
                set={(reminders) => update({ reminders })}
              />
              <div className="sc-help">
                {dateOnly && '日期提醒以当地 09:00 为准。'}
                {!form.reminders.length && !(windowed && form.remindOnOpen)
                  ? '未启用提醒'
                  : preview && targetMs(preview) < Date.now()
                    ? '提醒时间已过，不会补发'
                    : '站内通知' +
                      (user.verified && user.emailEnabled
                        ? ' + 邮件提醒'
                        : ' · 可在设置中开启邮件提醒')}
              </div>
            </>
          ) : (
            <div className="sc-help">已完成或取消的日程不会继续提醒。</div>
          )}
          <label className="sc-field">
            会议或考试链接（选填）
            <input
              className="sc-input"
              type="url"
              maxLength={2048}
              placeholder="https://"
              value={form.url}
              onChange={(e) => update({ url: e.target.value })}
            />
          </label>
          <label className="sc-field">
            备注（选填）
            <textarea
              className="sc-input"
              rows={2}
              maxLength={10000}
              value={form.note}
              onChange={(e) => update({ note: e.target.value })}
            />
          </label>
        </div>
        <div className="sc-split sc-footer">
          {error && (
            <div role="alert" className="sc-warn">
              {error}
            </div>
          )}
          <div className="sc-wrap">
            {activity && (
              <button
                type="button"
                className="sc-link"
                onClick={() => downloadEvent(activity, app.company)}
              >
                <CalendarPlus size={15} />
                导出日历文件
              </button>
            )}
            {activity && /^https?:\/\//i.test(activity.url) && (
              <a className="sc-link" href={activity.url} target="_blank" rel="noreferrer">
                <ExternalLink size={15} />
                打开链接
              </a>
            )}
          </div>
          <div className="sc-wrap">
            <button type="button" className="sc-btn" onClick={close} disabled={busy}>
              取消
            </button>
            <button className="sc-btn sc-primary" disabled={busy}>
              <Check size={16} />
              保存日程
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
