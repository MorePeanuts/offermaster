import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfigProvider, Modal } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import {
  Bell,
  CalendarDays,
  Columns3,
  FileInput,
  LayoutDashboard,
  Plus,
  Search,
  Settings2,
} from 'lucide-react'
import type { Application, Workspace } from '@offermaster/contracts'
import type { BoardAction, CommonProps, EditorProps } from './props'
import { api, ApiError, cleanDraft, messageOf } from './client'
import { Brand, Account, Settings } from './Account'
import { Applications } from './applications'
import { filterApps, initialFilter } from './applications/logic'
import { ActivityEditor, Schedule } from './schedule'
import { Transfer, exportCsv } from './Transfer'
import './shell.css'

const pages = [
  ['home', '工作台', LayoutDashboard],
  ['apps', '求职申请', Columns3],
  ['calendar', '日历', CalendarDays],
  ['settings', '设置', Settings2],
] as const
type Page = (typeof pages)[number][0]

function Root() {
  const [space, setSpace] = useState<Workspace | null>()
  const [failure, setFailure] = useState('')
  const revision = useRef(0)
  const refresh = useCallback(async () => {
    const id = ++revision.current
    try {
      const result = await api<Workspace>('workspace')
      if (id !== revision.current) return
      setSpace((prev) => {
        if (!prev || prev.user.email !== result.user.email) return result
        // Keep references stable while editing; requests also carry the original version.
        const existing = new Map(prev.apps.map((a) => [a.id, a]))
        result.apps = result.apps.map((a) => {
          const original = existing.get(a.id)
          return original?.version === a.version ? original : a
        })
        return result
      })
      setFailure('')
    } catch (e) {
      if (id !== revision.current) return
      if (e instanceof ApiError && e.status === 401) {
        setSpace(null)
        setFailure('')
      } else setFailure(messageOf(e))
    }
  }, [])
  useEffect(() => {
    const expire = () => {
      revision.current++
      setSpace(null)
    }
    window.addEventListener('expired', expire)
    void refresh()
    return () => window.removeEventListener('expired', expire)
  }, [refresh])
  useEffect(() => {
    if (!space) return
    const update = () => {
      if (!document.hidden) void refresh()
    }
    const timer = setInterval(update, 15000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [!!space, refresh])
  return (
    <>
      {failure && (
        <div className="warning-banner" role="alert">
          {failure}　<button onClick={refresh}>重新连接</button>
        </div>
      )}
      {space === undefined ? (
        <div className="loading">
          <Brand />
          正在连接工作台…
        </div>
      ) : space === null ? (
        <Account reload={refresh} />
      ) : (
        <Shell key={space.user.email} data={space} reload={refresh} />
      )}
    </>
  )
}

function Shell({ data, reload }: { data: Workspace; reload: () => Promise<void> }) {
  const { apps, user, notices } = data
  const [page, setPage] = useState<Page>('apps')
  const [view, setView] = useState<'board' | 'table'>('board')
  const [action, setAction] = useState<BoardAction | null>(null)
  const [overlay, setOverlay] = useState<'import' | 'inbox' | 'search'>()
  const [editor, setEditor] = useState<Pick<EditorProps, 'app' | 'activity' | 'date'>>()
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState('')
  const timer = useRef<number>(0)
  const unread = notices.filter((n) => !n.read).length
  const matches =
    overlay === 'search'
      ? filterApps(apps, { ...initialFilter, status: '', search: query }, user.timezone)
      : []
  const notify = useCallback((msg: string) => {
    setToast(msg)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3000)
  }, [])
  useEffect(
    () => () => {
      clearTimeout(timer.current)
    },
    [],
  )
  useEffect(() => {
    const search = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !editor &&
        !overlay &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault()
        setOverlay('search')
      }
    }
    window.addEventListener('keydown', search)
    return () => window.removeEventListener('keydown', search)
  }, [editor, overlay])
  const open = (action: BoardAction) => {
    setOverlay(undefined)
    setPage('apps')
    setAction(action)
  }
  async function change<T = void>(path: string, body: unknown, method?: string) {
    try {
      return await api<T>(path, body, method)
    } finally {
      await reload()
    }
  }
  const shared: CommonProps = {
    apps,
    user,
    notify,
    openApp: (app) => open({ kind: 'detail', id: app.id }),
    editActivity: (app, activity, date) => setEditor({ app, activity, date }),
    save: async (draft, app, label = '编辑申请') =>
      app
        ? change<Application>(
            'apps/' + app.id,
            { draft: cleanDraft(draft), version: app.version, label },
            'PUT',
          )
        : change<Application>('apps', cleanDraft(draft)),
  }
  const create = () => open({ kind: 'new' })
  const read = (id?: string) => change('read', { id }).catch((e) => notify(messageOf(e)))
  return (
    <div className="shell">
      <aside className="rail">
        <Brand />
        <nav>
          {pages.map(([key, name, Icon]) => (
            <button
              key={key}
              aria-current={page === key ? 'page' : undefined}
              onClick={() => setPage(key)}
            >
              <Icon size={18} />
              {name}
              {key === 'apps' && <span>{apps.filter((a) => a.status !== 'closed').length}</span>}
            </button>
          ))}
        </nav>
        <button className="rail-import" onClick={() => setOverlay('import')}>
          <FileInput size={17} />
          从表格导入
        </button>
        <button className="identity" onClick={() => setPage('settings')}>
          <i>{user.email[0].toUpperCase()}</i>
          <span>{user.email}</span>
        </button>
      </aside>
      <div className="shell-body">
        <header className="topbar">
          <button
            className="search-trigger"
            aria-label="全局搜索"
            onClick={() => setOverlay('search')}
          >
            <Search size={16} />
            <span>搜索全部申请</span>
            <kbd>⌘ K</kbd>
          </button>
          <button
            className="inbox-trigger"
            aria-label="通知中心"
            onClick={() => setOverlay('inbox')}
          >
            <Bell size={19} />
            {unread > 0 && <i>{unread}</i>}
          </button>
          <button className="shell-btn primary" onClick={create}>
            <Plus size={17} />
            新增申请
          </button>
        </header>
        <main className="shell-content">
          {page === 'apps' ? (
            <Applications
              {...shared}
              view={view}
              setView={setView}
              action={action}
              clearAction={() => setAction(null)}
              remove={(app) => change('apps/' + app.id, { version: app.version }, 'DELETE')}
              openImport={() => setOverlay('import')}
              exportCsv={exportCsv}
              history={(id) => api('apps/' + id + '/history')}
              batch={(items) =>
                change('batch', {
                  items: items.map((item) => ({ ...item, draft: cleanDraft(item.draft) })),
                })
              }
            />
          ) : page === 'settings' ? (
            <Settings
              {...data}
              reload={reload}
              notify={notify}
              logout={() => change('logout', {})}
            />
          ) : (
            <Schedule {...shared} view={page} newApp={create} />
          )}
        </main>
      </div>
      {overlay === 'import' && (
        <Transfer
          apps={apps}
          timezone={user.timezone}
          close={() => setOverlay(undefined)}
          apply={(items) => change('import', { items })}
          undo={(importId) => change('undo-import', { importId })}
          notify={notify}
        />
      )}
      {overlay === 'search' && (
        <Modal open title="搜索全部申请" footer={null} onCancel={() => setOverlay(undefined)}>
          <div className="stack">
            <input
              autoFocus
              placeholder="公司、岗位、标签或备注"
              aria-label="全部申请关键词"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="shell-results">
              {matches.map((a) => (
                <button key={a.id} onClick={() => shared.openApp(a)}>
                  <b>
                    {a.company} · {a.role || a.type}
                  </b>
                  <small>
                    {a.plan} {a.status === 'closed' ? '已结束' : a.stage} {a.step}
                  </small>
                </button>
              ))}
              {!matches.length && '没有找到匹配的申请'}
            </div>
          </div>
        </Modal>
      )}
      {overlay === 'inbox' && (
        <Modal open title="通知中心" footer={null} onCancel={() => setOverlay(undefined)}>
          <div className="shell-row">
            未读 {unread} 条
            <button className="link-btn" disabled={!unread} onClick={() => void read()}>
              全部标为已读
            </button>
          </div>
          <div className="shell-results">
            {!notices.length && <p>暂无通知。到达提醒时间后，消息会显示在这里。</p>}
            {notices.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  if (!n.read) void read(n.id)
                  const app = apps.find((a) => a.id === n.appId)
                  if (app) shared.openApp(app)
                }}
              >
                {n.read ? n.title : <b>● {n.title}</b>}
                <small>{new Date(n.at).toLocaleString('zh-CN', { timeZone: user.timezone })}</small>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {editor && <ActivityEditor {...shared} {...editor} close={() => setEditor(undefined)} />}
      {toast && (
        <div className="shell-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <ConfigProvider
    locale={zhCN}
    theme={{ token: { colorPrimary: '#087b66', borderRadius: 9, fontFamily: 'inherit' } }}
  >
    <Root />
  </ConfigProvider>,
)
