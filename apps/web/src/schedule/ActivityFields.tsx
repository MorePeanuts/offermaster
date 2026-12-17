import { DateTime } from 'luxon'
import { useState } from 'react'
import { Alert, Button, Checkbox, Input, InputNumber, Segmented, Select, Switch } from 'antd'
import { AlarmClock, Plus } from 'lucide-react'
import { targetMs } from '@offermaster/domain'
import { type Activity, type Profile, activitySchema } from '@offermaster/contracts'
import { CalendarPicker, confirmPicker, pickerValue, ZoneSelect } from '../controls'
import { candidates, zoneLabel } from './dates'
import { buildActivity, defaultReminders, offsetLabel, type FormState } from './form'
import { kindLabels, statusLabels, activityText } from './logic'

const hints = {
  event: '如技术二面、线下面谈',
  window: '如在线测评、限时笔试',
  deadline: '如确认出席、补交材料',
  followup: '如询问面试结果',
}

function ReminderPicker({
  id,
  selected,
  set,
}: {
  id: string
  selected: number[]
  set: (next: number[]) => void
}) {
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
          name={id + '-customMinutes'}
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

export function readActivityFields(form: FormState, data: FormData) {
  let preview = buildActivity(form)
  if (!preview.title) throw new Error('请填写日程名称')
  // InputNumber may still display unparsed text while onChange holds the last valid value.
  const duration = data.get(form.id + '-duration')
  if (duration && Number(duration) !== preview.duration)
    throw new Error('作答时长应为 1 到 10080 的整数')
  const custom = data.get(form.id + '-customMinutes')
  if (custom && (!Number.isInteger(Number(custom)) || Number(custom) < 0 || Number(custom) > 10080))
    throw new Error('自定义提前分钟数应为 0 到 10080 的整数')
  if (custom && !preview.reminders.includes(Number(custom))) {
    if (preview.reminders.length >= 10) throw new Error('单个日程最多设置 10 个提前提醒')
    preview = { ...preview, reminders: [...preview.reminders, Number(custom)] }
  }
  if (preview.url && !/^https?:\/\//i.test(preview.url))
    throw new Error('链接需以 https:// 或 http:// 开头')

  if (!activitySchema.safeParse(preview).success)
    throw new Error('请检查日程的时间、链接和提醒设置')
  return preview
}

export function ActivityFields({
  form,
  user,
  update,
  warnings = [],
  slot,
  mode,
}: {
  form: FormState
  user: Profile
  update: (patch: Partial<FormState>) => void
  warnings?: string[]
  slot?: { start: number; end: number } | null
  mode?: 'assessment' | 'interview'
}) {
  const { kind, timezone, dateOnly } = form
  const windowed = kind === 'window'
  const showEnd = windowed || (kind === 'event' && !dateOnly)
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
        <label htmlFor={form.id + '-' + field}>{label}</label>
        <div className={dateOnly ? 'sc-day-input' : 'sc-datetime'}>
          <CalendarPicker
            onKeyDown={confirmPicker}
            id={form.id + '-' + field}
            aria-label={mode === 'interview' && field === 'start' ? '后续日期' : dateLabel}
            format="yyyy-MM-dd"
            value={pickerValue(date)}
            placeholder="选择日期"
            onChange={(day) =>
              change(
                !day
                  ? ''
                  : day.toISODate()! + (dateOnly || (mode && !time) ? '' : 'T' + (time || '09:00')),
              )
            }
          />
          {!dateOnly && (
            <CalendarPicker.TimePicker
              onKeyDown={confirmPicker}
              aria-label={mode === 'interview' && field === 'start' ? '后续时间' : label}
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

  let preview: Activity | undefined
  try {
    preview = buildActivity(form)
  } catch {
    /* Keep incomplete input editable until submit. */
  }
  const targetDescription = form.reservedAt
    ? '预留作答开始'
    : windowed
      ? form.duration && !dateOnly
        ? '最晚开始'
        : '窗口截止'
      : kind === 'event'
        ? '场次开始'
        : kindLabels[kind]

  return (
    <>
      {mode !== 'interview' && (
        <Segmented<Activity['kind']>
          block
          aria-label="日程类型"
          value={kind}
          options={(Object.keys(kindLabels) as Activity['kind'][])
            .filter((k) => !mode || k !== 'followup')
            .map((value) => ({
              value,
              label: kindLabels[value],
            }))}
          onChange={(k) =>
            update({ kind: k, reminders: defaultReminders[k], remindOnOpen: k === 'window' })
          }
        />
      )}
      {!mode && (
        <div className="sc-columns sc-name">
          <label className="sc-field">
            日程名称
            <Input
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
      )}
      <div className="sc-split">
        <div className="sc-tick">
          <Switch
            id={form.id + '-date-only'}
            aria-label="仅日期"
            checked={dateOnly}
            onChange={precision}
          />
          <label htmlFor={form.id + '-date-only'}>仅日期</label>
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
            name={form.id + '-duration'}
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
        <Alert key={i} type="warning" showIcon title={w} />
      ))}
      {form.reservedAt ? (
        <Button type="link" onClick={() => update({ reservedAt: undefined })}>
          解除作答预留，按窗口提醒
        </Button>
      ) : (
        slot &&
        form.status === 'pending' && (
          <Button
            type="dashed"
            block
            onClick={() => update({ reservedAt: new Date(slot.start).toISOString() })}
          >
            预留 {DateTime.fromMillis(slot.start, { zone: timezone }).toFormat('M/d HH:mm')} –{' '}
            {DateTime.fromMillis(slot.end, { zone: timezone }).toFormat('M/d HH:mm')} 作答
          </Button>
        )
      )}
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
            id={form.id}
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
    </>
  )
}
