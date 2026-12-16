import { Button, Checkbox, Input, Select } from 'antd'
import { CalendarPicker, confirmPicker, options, pickerValue } from '../controls'
import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Settings2 } from 'lucide-react'
import { DateTime } from 'luxon'
import { stages, types, type Application, type Draft, type Stage } from '@offermaster/contracts'
import type { BoardProps } from '../props'
import { byUrgency, fieldLabels, followUp, move, statuses } from './logic'
import { NextAction } from './lanes'

const keys = [
  'role',
  'type',
  'plan',
  'stage',
  'step',
  'status',
  'waiting',
  'activities',
  'city',
  'batch',
  'channel',
  'notes',
] as const
type Column = (typeof keys)[number]
type Editable = Exclude<Column, 'activities' | 'status' | 'type' | 'stage'>
type Sort = { key: Column | 'company'; descending: boolean }

interface Props extends BoardProps {
  show: (a: Application) => void
}

export function ApplicationTable({ apps, user, save, show, batch, notify }: Props) {
  const [columns, setColumns] = useState<Column[]>(keys.slice(0, 8))
  const [customize, setCustomize] = useState(false)
  const [ids, setIds] = useState<string[]>([])
  const [order, setOrder] = useState<Sort>({ key: 'activities', descending: false })
  const [pending, setPending] = useState(false)
  const selected = apps.filter((a) => ids.includes(a.id))
  const displayed = keys.filter((key) => columns.includes(key))
  const rows = [...apps].sort((a, b) => {
    const k = order.key
    const cmp =
      k === 'activities'
        ? byUrgency(a, b)
        : k === 'stage'
          ? stages.indexOf(a.stage) - stages.indexOf(b.stage)
          : a[k].localeCompare(b[k], 'zh-CN')
    return order.descending ? -cmp : cmp
  })
  async function update(a: Application, draft: Draft, k: Column) {
    try {
      await save(draft, a, '修改' + fieldLabels[k])
      notify('已修改' + fieldLabels[k])
      return true
    } catch (err) {
      notify((err as Error).message)
      return false
    }
  }
  async function apply(label: string, edit: (a: Application) => Draft) {
    if (pending || !selected.length) return
    setPending(true)
    try {
      await batch(selected.map((a) => ({ id: a.id, version: a.version, draft: edit(a), label })))
      setIds([])
      notify('已批量更新 ' + selected.length + ' 份申请')
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setPending(false)
    }
  }

  function cell(a: Application, k: Column) {
    if (k === 'status') return statuses[a.status]
    if (k === 'activities')
      return (
        <button className="om-cell-link" onClick={() => show(a)}>
          <NextAction app={a} zone={user.timezone} />
        </button>
      )
    if (k === 'type' || k === 'stage')
      return (
        <Select
          aria-label={a.company + ' ' + fieldLabels[k]}
          className="om-cell-select"
          size="small"
          variant="borderless"
          value={a[k]}
          options={options(k === 'type' ? types : stages)}
          disabled={k === 'stage' && a.status === 'closed'}
          onChange={(value) => {
            const draft =
              k === 'stage' ? move(a, value as Stage) : { ...a, type: value as Draft['type'] }
            void update(a, draft, k)
          }}
        />
      )
    return (
      <EditableCell
        app={a}
        column={k}
        submit={(base, value) => update(base, { ...base, [k]: value }, k)}
      />
    )
  }

  return (
    <div className="om-table-box">
      <div className="om-table-tools">
        {!selected.length && <small>点击单元格编辑，按 Enter 或移出焦点保存</small>}
        {selected.length > 0 && (
          <BatchEdit
            apps={selected}
            pending={pending}
            apply={apply}
            timezone={user.timezone}
            cancel={() => setIds([])}
          />
        )}
        <Button type="link" onClick={() => setCustomize(!customize)} aria-expanded={customize}>
          <Settings2 size={15} />
          列显示
        </Button>
      </div>
      {customize && (
        <div className="om-inline om-columns">
          {keys.map((k) => (
            <Checkbox
              key={k}
              checked={columns.includes(k)}
              onChange={(e) =>
                setColumns(e.target.checked ? [...columns, k] : columns.filter((c) => c !== k))
              }
            >
              {fieldLabels[k]}
            </Checkbox>
          ))}
        </div>
      )}
      <div className="om-table-scroll">
        <table aria-label="申请列表">
          <thead>
            <tr>
              <th>
                <Checkbox
                  aria-label="全选当前筛选结果"
                  disabled={!apps.length}
                  checked={apps.length > 0 && selected.length === apps.length}
                  indeterminate={selected.length > 0 && selected.length < apps.length}
                  onChange={(e) => setIds(e.target.checked ? apps.map((a) => a.id) : [])}
                />
              </th>
              {(['company', ...displayed] as const).map((k) => {
                const sorted = order.key === k
                const Icon = sorted ? (order.descending ? ArrowDown : ArrowUp) : ArrowUpDown
                return (
                  <th
                    key={k}
                    aria-sort={sorted ? (order.descending ? 'descending' : 'ascending') : 'none'}
                  >
                    <button
                      onClick={() => setOrder({ key: k, descending: sorted && !order.descending })}
                    >
                      {k === 'activities' ? '最近安排' : fieldLabels[k]}
                      <Icon size={13} />
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} data-selected={ids.includes(a.id)}>
                <td>
                  <Checkbox
                    aria-label={'选择 ' + a.company + ' ' + a.role}
                    checked={ids.includes(a.id)}
                    onChange={(e) =>
                      setIds(e.target.checked ? [...ids, a.id] : ids.filter((id) => id !== a.id))
                    }
                  />
                </td>
                <td>
                  <button className="om-company" onClick={() => show(a)} title={a.company}>
                    {a.company}
                  </button>
                </td>
                {displayed.map((k) => (
                  <td key={k}>{cell(a, k)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>暂无申请</p>}
      </div>
    </div>
  )
}

function EditableCell({
  app,
  column,
  submit,
}: {
  app: Application
  column: Editable
  submit: (base: Application, value: string) => Promise<boolean>
}) {
  const [edit, setEdit] = useState<{ base: Application; value: string }>()
  const [saving, setSaving] = useState(false)
  const multiline = column === 'notes'
  const Component = multiline ? Input.TextArea : Input
  return (
    <Component
      className="om-cell-input"
      size="small"
      variant="borderless"
      aria-label={app.company + ' ' + fieldLabels[column]}
      title={app[column]}
      value={edit?.value ?? app[column]}
      placeholder="—"
      maxLength={multiline ? 20000 : 500}
      readOnly={saving}
      onChange={(e) => setEdit({ base: edit?.base || app, value: e.target.value })}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter' && !e.shiftKey) e.currentTarget.blur()
        if (e.key === 'Escape') setEdit(undefined)
      }}
      onBlur={async () => {
        if (!edit || saving) return
        if (edit.value === edit.base[column]) {
          setEdit(undefined)
          return
        }
        setSaving(true)
        if (await submit(edit.base, edit.value)) setEdit(undefined)
        setSaving(false)
      }}
    />
  )
}

function BatchEdit({
  apps,
  pending,
  timezone,
  apply,
  cancel,
}: {
  apps: Application[]
  pending: boolean
  timezone: string
  apply: (label: string, edit: (a: Application) => Draft) => void
  cancel: () => void
}) {
  const [operation, setOperation] = useState('follow')
  const [value, setValue] = useState('')
  const blocked = operation === 'stage' && apps.some((a) => a.status === 'closed')
  return (
    <form
      className="om-inline om-batch"
      onSubmit={(e) => {
        e.preventDefault()
        if (blocked || !value.trim()) return
        if (operation === 'stage') apply('批量切换阶段', (a) => move(a, value as Stage))
        else if (operation === 'follow') apply('批量添加跟进', (a) => followUp(a, value, timezone))
        else apply('批量修改计划', (a) => ({ ...a, plan: value.trim() }))
      }}
    >
      <small>已选 {apps.length} 项</small>
      <Select
        aria-label="选择批量操作"
        value={operation}
        options={[
          { value: 'follow', label: '添加跟进' },
          { value: 'stage', label: '切换阶段' },
          { value: 'plan', label: '更改计划' },
        ]}
        onChange={(v) => {
          setOperation(v)
          setValue('')
        }}
      />
      {operation === 'stage' ? (
        <Select
          aria-label="目标阶段"
          placeholder="选择阶段"
          value={value || undefined}
          options={options(stages)}
          onChange={setValue}
        />
      ) : operation === 'follow' ? (
        <CalendarPicker
          onKeyDown={confirmPicker}
          aria-label="跟进日期"
          placeholder="跟进日期"
          format="yyyy-MM-dd"
          disabledDate={(date) => date.toISODate()! < DateTime.now().setZone(timezone).toISODate()!}
          value={pickerValue(value)}
          onChange={(date) => setValue(date?.toISODate() ?? '')}
        />
      ) : (
        <Input
          required
          aria-label="计划名称"
          placeholder="计划名称"
          maxLength={500}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      {blocked && <small>请取消选择已结束的申请</small>}
      {apps.length > 500 && <small>每次最多修改 500 项</small>}
      <Button
        htmlType="submit"
        type="primary"
        disabled={pending || blocked || apps.length > 500 || !value.trim()}
      >
        应用
      </Button>
      <Button htmlType="button" type="link" onClick={cancel}>
        取消
      </Button>
    </form>
  )
}
