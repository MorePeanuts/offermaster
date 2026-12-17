import { nextAction } from '@offermaster/domain'
import { Button, Empty, Input, Segmented, Select, Tag } from 'antd'
import { options } from '../controls'
import { useEffect, useState } from 'react'
import { List, Columns3, Plus, Search, SlidersHorizontal, Table2, X } from 'lucide-react'
import {
  stages,
  types,
  type Application,
  type Draft,
  type JobType,
  type Stage,
} from '@offermaster/contracts'
import type { BoardAction, BoardProps } from '../props'
import {
  duplicateIds,
  identifyingDetails,
  byUrgency,
  filterApps,
  initialFilter,
  statuses,
  type Filter,
} from './logic'
import { Lanes, NextAction } from './lanes'
import { ApplicationSummary } from './summary'
import { ApplicationTable } from './table'
import { ApplicationPanel } from './panel'
import { choices, SavedFilters } from './saved-filters'
import './applications.css'

type Panel = BoardAction | { kind: 'new'; initial: Partial<Draft> }

export function Applications(props: BoardProps) {
  const { action, apps, clearAction, view, setView, notify } = props
  const [filter, setFilter] = useState<Filter>(initialFilter)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [expanded, setExpanded] = useState(false)
  const filtered = filterApps(apps, filter, props.user.timezone).sort(byUrgency)
  const duplicates = duplicateIds(filtered)
  const plans = [
    ...new Set(
      apps
        .map((a) => a.plan)
        .concat(filter.plan)
        .filter(Boolean),
    ),
  ]
  const waiting = [
    ...new Set(
      apps
        .map((a) => nextAction(a, Date.now()))
        .concat(filter.waiting)
        .filter(Boolean),
    ),
  ]
  const detail = panel?.kind === 'detail' ? apps.find((a) => a.id === panel.id) : undefined
  useEffect(() => {
    if (action) {
      setPanel(action)
      clearAction()
    }
  }, [action, clearAction])

  function add(stage?: Stage) {
    setPanel({
      kind: 'new',
      initial: {
        plan: filter.plan,
        stage: stage || (filter.stage as Stage) || stages[0],
        type: (filter.type as JobType) || types[0],
      },
    })
  }
  function show(a: Application) {
    setPanel({ kind: 'detail', id: a.id })
  }
  function set<K extends keyof Filter>(key: K, value: string) {
    setFilter({ ...filter, [key]: value })
  }
  const hiddenFilters = [filter.stage, filter.waiting, filter.time].filter(Boolean).length
  const activeFilter = Object.keys(initialFilter).some(
    (k) => filter[k as keyof Filter] !== initialFilter[k as keyof Filter],
  )
  const clear = () => setFilter(initialFilter)
  const noResults =
    apps.length > 0 && !filtered.length ? (
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的申请">
        <Button type="link" onClick={clear}>
          清空筛选
        </Button>
      </Empty>
    ) : undefined

  return (
    <section className="om-apps">
      <header className="om-head">
        <h1>求职申请</h1>
        <Tag variant="filled">{filtered.length}</Tag>
        {!!apps.length && <ApplicationSummary apps={apps} filtered={filtered} />}
      </header>

      <div className="om-tools">
        <Segmented<'board' | 'table' | 'list'>
          className="om-switch"
          aria-label="申请视图"
          value={view}
          onChange={setView}
          options={[
            { value: 'board', icon: <Columns3 size={15} />, label: '看板' },
            { value: 'list', icon: <List size={15} />, label: '列表' },
            { value: 'table', icon: <Table2 size={15} />, label: '表格' },
          ]}
        />
        <Input
          className="om-search"
          prefix={<Search size={16} />}
          allowClear
          placeholder="搜索公司、岗位、标签"
          aria-label="搜索申请"
          value={filter.search}
          onChange={(e) => set('search', e.target.value)}
        />
        <Select
          aria-label="申请计划"
          showSearch={{ optionFilterProp: 'label' }}
          value={filter.plan}
          onChange={(v) => set('plan', v)}
          options={[{ value: '', label: '全部计划' }, ...options(plans)]}
        />
        <Select
          aria-label="申请类型"
          value={filter.type}
          onChange={(v) => set('type', v)}
          options={[{ value: '', label: '全部类型' }, ...options(types)]}
        />
        <Select
          aria-label="申请状态"
          value={filter.status}
          onChange={(v) => set('status', v)}
          options={[
            { value: 'open', label: '未结束' },
            ...Object.entries(statuses).map(([value, label]) => ({ value, label })),
            { value: '', label: '所有状态' },
          ]}
        />
        <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <SlidersHorizontal size={15} />
          筛选{hiddenFilters > 0 && ' · ' + hiddenFilters}
        </Button>
        {activeFilter && (
          <Button type="link" onClick={clear}>
            <X size={14} />
            清空
          </Button>
        )}
      </div>
      {expanded && (
        <div className="om-tools">
          <Select
            aria-label="筛选阶段"
            value={filter.stage}
            onChange={(v) => set('stage', v)}
            options={[{ value: '', label: '全部阶段' }, ...options(stages)]}
          />
          <Select
            aria-label="下一步"
            showSearch={{ optionFilterProp: 'label' }}
            value={filter.waiting}
            onChange={(v) => set('waiting', v)}
            options={[{ value: '', label: '所有下一步' }, ...options(waiting)]}
          />
          <Select
            aria-label="筛选时间"
            value={filter.time}
            onChange={(v) => set('time', v)}
            options={[
              { value: '', label: '不限时间' },
              ...Object.entries(choices).map(([value, label]) => ({ value, label })),
            ]}
          />
          <SavedFilters
            key={props.user.email}
            email={props.user.email}
            filter={filter}
            apply={setFilter}
            notify={notify}
          />
        </div>
      )}

      {!apps.length && (
        <div className="om-welcome">
          <div>
            <strong>从第一份申请开始</strong>
            <p>只填公司或项目名就能建卡，后续随时补充岗位、面试与提醒。</p>
          </div>
          <Button type="primary" onClick={() => add()}>
            <Plus size={16} />
            新建申请
          </Button>
        </div>
      )}
      {view === 'board' ? (
        <>
          {noResults}
          <Lanes duplicates={duplicates} {...props} apps={filtered} show={show} add={add} />
        </>
      ) : view === 'list' ? (
        <div className="om-list">
          {noResults}
          {filtered.map((a) => (
            <Button className="om-list-row" key={a.id} onClick={() => show(a)}>
              <span>
                <strong>{a.company}</strong> · {a.role || a.type}
                <small>{[a.plan, a.stage, a.step, a.result].filter(Boolean).join(' · ')}</small>
                {duplicates.has(a.id) && (
                  <small>{identifyingDetails(a, props.user.timezone)}</small>
                )}
              </span>
              <span>
                <NextAction app={a} zone={props.user.timezone} card />
              </span>
            </Button>
          ))}
        </div>
      ) : (
        <ApplicationTable
          duplicates={duplicates}
          {...props}
          apps={filtered}
          show={show}
          emptyText={noResults}
        />
      )}

      {panel && (panel.kind === 'new' || detail) && (
        <ApplicationPanel
          key={detail?.id || 'new'}
          {...props}
          app={detail}
          initial={'initial' in panel ? panel.initial : {}}
          onDismiss={() => setPanel(null)}
          onCreated={(app) => {
            if (!filterApps([app], filter, props.user.timezone).length) clear()
            show(app)
            notify('已新增申请')
          }}
        />
      )}
    </section>
  )
}
