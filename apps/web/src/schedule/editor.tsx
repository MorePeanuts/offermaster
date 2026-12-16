import { targetMs } from '@offermaster/domain'
import { useMemo, useState } from 'react'
import { Button, Checkbox, Input, InputNumber, Modal, Segmented, Select, Switch } from 'antd'
import { CalendarPicker, confirmPicker, pickerValue, ZoneSelect } from '../controls'
import { AlarmClock, CalendarPlus, Check, ExternalLink, Plus, TriangleAlert } from 'lucide-react'
import type { Activity } from '@offermaster/contracts'
import type { EditorProps } from '../props'
import { candidates, zoneLabel } from './dates'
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
        <Button
          htmlType="button"
          key={n}
          className="sc-choice"
          size="small"
          aria-pressed={selected.includes(n)}
          disabled={!selected.includes(n) && selected.length >= 10}
          onClick={() => toggle(n)}
        >
          {offsetLabel(n)}
        </Button>
      ))}
      <div className="sc-custom">
        <InputNumber
          size="small"
          controls={false}
          changeOnBlur={false}
          value={extra === '' ? null : Number(extra)}
          name="customMinutes"
          aria-label="自定义提前分钟数"
          placeholder="分钟"
          onChange={(n) => setExtra(n?.toString() ?? '')}
          onPressEnter={(e) => {
            e.preventDefault()
            addExtra()
          }}
        />
        <Button
          htmlType="button"
          className="sc-choice"
          size="small"
          disabled={!valid || selected.includes(minutes) || selected.length >= 10}
          aria-label="添加自定义提醒"
          onClick={addExtra}
        >
          <Plus size={14} />
        </Button>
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
    const dateLabel = dateOnly
      ? label
      : label.includes('时间')
        ? label.replace('时间', '日期')
        : label + '日期'
    const [date, time] = form[field].split('T')
    const change = (value: string) => update({ [field]: value, [offset]: undefined })
    return (
      <div className="sc-field">
        <label htmlFor={'sc-' + field}>{label}</label>
        <div className={dateOnly ? 'sc-day-input' : 'sc-datetime'}>
          <CalendarPicker
            onKeyDown={confirmPicker}
            id={'sc-' + field}
            aria-label={dateLabel}
            format="yyyy-MM-dd"
            value={pickerValue(date)}
            placeholder="选择日期"
            onChange={(day) =>
              change(!day ? '' : day.toISODate()! + (dateOnly ? '' : 'T' + (time || '09:00')))
            }
          />
          {!dateOnly && (
            <CalendarPicker.TimePicker
              onKeyDown={confirmPicker}
              aria-label={label}
              format="HH:mm"
              needConfirm={false}
              showNow={false}
              allowClear={false}
              placeholder="时间"
              value={time ? pickerValue('2000-01-01T' + time) : null}
              onChange={(clock) => {
                const day = date || form.start.slice(0, 10)
                if (clock && day) change(day + 'T' + clock.toFormat('HH:mm'))
              }}
            />
          )}
        </div>
        {options.length > 1 && (
          <Select<number>
            aria-label={label + '的 UTC 偏移'}
            placeholder="选择夏令时偏移"
            value={form[offset]}
            onChange={(v) => update({ [offset]: v })}
            options={options.map((option) => ({
              value: option.offset,
              label: 'UTC' + option.toFormat('ZZ'),
            }))}
          />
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
    // InputNumber may still display unparsed text while onChange holds the last valid value.
    const data = new FormData(element)
    const duration = data.get('duration')
    if (duration && Number(duration) !== preview.duration)
      return setError('作答时长应为 1 到 10080 的整数')
    const custom = data.get('customMinutes')
    if (
      custom &&
      (!Number.isInteger(Number(custom)) || Number(custom) < 0 || Number(custom) > 10080)
    )
      return setError('自定义提前分钟数应为 0 到 10080 的整数')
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
          <Segmented<Activity['kind']>
            block
            aria-label="日程类型"
            value={kind}
            options={(Object.keys(kindLabels) as Activity['kind'][]).map((value) => ({
              value,
              label: kindLabels[value],
            }))}
            onChange={(k) =>
              update({ kind: k, reminders: defaultReminders[k], remindOnOpen: k === 'window' })
            }
          />
          <div className="sc-columns sc-name">
            <label className="sc-field">
              日程名称
              <Input
                required
                maxLength={200}
                value={form.title}
                placeholder={hints[kind]}
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <label className="sc-field">
              状态
              <Select<Activity['status']>
                aria-label="状态"
                value={form.status}
                onChange={(status) => update({ status })}
                options={Object.entries(statusLabels).map(([value, label]) => ({
                  value: value as Activity['status'],
                  label,
                }))}
              />
            </label>
          </div>
          <div className="sc-split">
            <div className="sc-tick">
              <Switch
                id="sc-date-only"
                aria-label="仅日期"
                checked={dateOnly}
                onChange={precision}
              />
              <label htmlFor="sc-date-only">仅日期</label>
            </div>
            <ZoneSelect
              label="日程时区"
              className="sc-zone"
              value={timezone}
              onChange={(value) =>
                update({ timezone: value, startOffset: undefined, endOffset: undefined })
              }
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
              <InputNumber
                name="duration"
                changeOnBlur={false}
                placeholder="要求截止前交卷时填写，仅须登录请留空"
                value={form.duration ? Number(form.duration) : null}
                onChange={(v) => update({ duration: v?.toString() ?? '' })}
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
                  <Checkbox
                    checked={!!form.remindOnOpen}
                    onChange={(e) => update({ remindOnOpen: e.target.checked })}
                  >
                    开放时提醒
                  </Checkbox>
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
            <Input
              type="url"
              maxLength={2048}
              placeholder="https://"
              value={form.url}
              onChange={(e) => update({ url: e.target.value })}
            />
          </label>
          <label className="sc-field">
            备注（选填）
            <Input.TextArea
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
              <a className="sc-link" href={activity.url} target="_blank" rel="noreferrer">
                <ExternalLink size={15} />
                打开链接
              </a>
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
