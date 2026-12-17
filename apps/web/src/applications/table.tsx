import { changeFocus, nextAction } from '@offermaster/domain'
import { Button, Checkbox, Input, Popover, Select, Table, type TableColumnsType } from 'antd'
import { CalendarPicker, confirmPicker, options, pickerValue } from '../controls'
import { useState } from 'react'
import { Settings2 } from 'lucide-react'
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

interface Props extends BoardProps {
  duplicates: Set<string>
  emptyText?: React.ReactNode
  show: (a: Application) => void
}

export function ApplicationTable({
  duplicates,
  apps,
  user,
  save,
  show,
  batch,
  notify,
  emptyText,
}: Props) {
  const [columns, setColumns] = useState<Column[]>([
    'role',
    'stage',
    'step',
    'status',
    'waiting',
    'activities',
  ])
  const [ids, setIds] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const selected = apps.filter((a) => ids.includes(a.id))
  const displayed = keys.filter((key) => columns.includes(key))
  const tableColumns: TableColumnsType<Application> = (['company', ...displayed] as const).map(
    (k) => ({
      key: k,
      title: k === 'activities' ? '最近安排' : fieldLabels[k],
      width:
        k === 'activities' || k === 'notes'
          ? 246
          : k === 'company'
            ? 136
            : k === 'status'
              ? 100
              : k === 'type'
                ? 110
                : 145,
      fixed: k === 'company' ? 'start' : undefined,
      defaultSortOrder: k === 'activities' ? 'ascend' : undefined,
      sorter: (a, b) =>
        k === 'activities'
          ? byUrgency(a, b)
          : k === 'stage'
            ? stages.indexOf(a.stage) - stages.indexOf(b.stage)
            : k === 'waiting'
              ? nextAction(a, Date.now()).localeCompare(nextAction(b, Date.now()), 'zh-CN')
              : a[k].localeCompare(b[k], 'zh-CN'),
      render: (_, app) =>
        k === 'company' ? (
          <Button type="link" className="om-company" onClick={() => show(app)} title={app.company}>
            {app.company}
            {duplicates.has(app.id) && (
              <small> · {app.city || app.batch || app.id.slice(0, 6)}</small>
            )}
          </Button>
        ) : (
          cell(app, k)
        ),
    }),
  )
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
        <Button type="text" className="om-cell-link" onClick={() => show(a)}>
          <NextAction app={a} zone={user.timezone} />
        </Button>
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
        submit={(base, value) =>
          update(
            base,
            k === 'step'
              ? changeFocus(base, base.stage, value)
              : { ...base, [k]: k === 'waiting' ? value.trim() : value },
            k,
          )
        }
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
        <Popover
          trigger="click"
          title="显示列"
          placement="bottomRight"
          content={
            <Checkbox.Group
              className="om-columns"
              value={columns}
              options={keys.map((key) => ({ label: fieldLabels[key], value: key }))}
              onChange={setColumns}
            />
          }
        >
          <Button type="link" icon={<Settings2 size={15} />}>
            列显示
          </Button>
        </Popover>
      </div>
      <Table<Application>
        aria-label="申请列表"
        rowKey="id"
        locale={{ emptyText }}
        size="small"
        pagination={false}
        scroll={{ x: 'max-content', y: '70vh' }}
        columns={tableColumns}
        dataSource={apps}
        sortDirections={['ascend', 'descend', 'ascend']}
        rowSelection={{
          fixed: true,
          columnWidth: 42,
          selectedRowKeys: selected.map((a) => a.id),
          getTitleCheckboxProps: () => ({ 'aria-label': '全选当前筛选结果' }),
          getCheckboxProps: (app) => ({ 'aria-label': '选择 ' + app.company + ' ' + app.role }),
          onChange: (keys) => setIds(keys.map(String)),
        }}
      />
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
      value={edit?.value ?? (column === 'waiting' ? nextAction(app, Date.now()) : app[column])}
      placeholder={column === 'waiting' ? nextAction(app, Date.now()) || '—' : '—'}
      title={
        column === 'waiting'
          ? app.waiting
            ? '手动设置，清空后恢复自动推导'
            : '自动推导，输入可覆盖'
          : app[column]
      }
      maxLength={multiline ? 20000 : 500}
      readOnly={saving || (app.status === 'closed' && (column === 'waiting' || column === 'step'))}
      onFocus={(e) => {
        if (column === 'waiting' && !app.waiting) e.currentTarget.select()
      }}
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
