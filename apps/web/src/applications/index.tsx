import { useEffect, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Columns3,
  Plus,
  Search,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react'
import {
  stages,
  types,
  type Application,
  type Draft,
  type JobType,
  type Stage,
} from '@offermaster/contracts'
import type { BoardAction, BoardProps } from '../props'
import { byUrgency, filterApps, initialFilter, statuses, type Filter } from './logic'
import { Lanes } from './lanes'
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
        .map((a) => a.waiting)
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

  return (
    <section className="om-apps">
      <header className="om-head">
        <div className="om-inline">
          <h1>求职申请</h1>
          <span className="om-total">{filtered.length}</span>
        </div>
        <div className="om-inline">
          <button className="om-button" onClick={props.openImport}>
            <ArrowUpFromLine size={15} />
            导入
          </button>
          <button
            className="om-button"
            onClick={() => props.exportCsv(filtered)}
            disabled={!filtered.length}
            title="导出当前筛选结果"
          >
            <ArrowDownToLine size={15} />
            导出
          </button>
        </div>
      </header>

      <div className="om-tools">
        <div className="om-switch">
          <button aria-pressed={view === 'board'} onClick={() => setView('board')}>
            <Columns3 size={15} />
            看板
          </button>
          <button aria-pressed={view === 'table'} onClick={() => setView('table')}>
            <Table2 size={15} />
            表格
          </button>
        </div>
        <label className="om-search">
          <Search size={16} />
          <input
            type="search"
            placeholder="搜索公司、岗位、标签"
            aria-label="搜索申请"
            value={filter.search}
            onChange={(e) => set('search', e.target.value)}
          />
        </label>
        <select
          aria-label="申请计划"
          value={filter.plan}
          onChange={(e) => set('plan', e.target.value)}
        >
          <option value="">全部计划</option>
          {plans.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label="申请类型"
          value={filter.type}
          onChange={(e) => set('type', e.target.value)}
        >
          <option value="">全部类型</option>
          {types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select
          aria-label="申请状态"
          value={filter.status}
          onChange={(e) => set('status', e.target.value)}
        >
          <option value="open">未结束</option>
          {Object.entries(statuses).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
          <option value="">所有状态</option>
        </select>
        <button
          className="om-button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <SlidersHorizontal size={15} />
          筛选{hiddenFilters > 0 && ' · ' + hiddenFilters}
        </button>
        {activeFilter && (
          <button className="om-link" onClick={clear}>
            <X size={14} />
            清空
          </button>
        )}
      </div>
      {expanded && (
        <div className="om-tools">
          <select
            aria-label="筛选阶段"
            value={filter.stage}
            onChange={(e) => set('stage', e.target.value)}
          >
            <option value="">全部阶段</option>
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="下一步"
            value={filter.waiting}
            onChange={(e) => set('waiting', e.target.value)}
          >
            <option value="">所有下一步</option>
            {waiting.map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
          <select
            aria-label="筛选时间"
            value={filter.time}
            onChange={(e) => set('time', e.target.value)}
          >
            <option value="">不限时间</option>
            {Object.entries(choices).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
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
          <div className="om-inline">
            <button className="om-button primary" onClick={() => add()}>
              <Plus size={16} />
              新建申请
            </button>
            <button className="om-button" onClick={props.openImport}>
              从表格粘贴
            </button>
          </div>
        </div>
      )}
      {apps.length > 0 && !filtered.length && (
        <div className="om-no-results">
          暂无符合条件的申请
          <button className="om-link" onClick={clear}>
            清空筛选
          </button>
        </div>
      )}
      {view === 'board' ? (
        <Lanes {...props} apps={filtered} show={show} add={add} />
      ) : (
        <ApplicationTable {...props} apps={filtered} show={show} />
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
