import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, ConfigProvider, Input, Modal } from 'antd'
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
import type { Workspace } from '@offermaster/contracts'
import type { BoardAction, CommonProps, EditorProps } from './props'
import { QueryClientProvider } from '@tanstack/react-query'
import { messageOf } from './client'
import { createQueryClient, useWorkspace, useApplicationActions } from './queries'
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
  const { data: space, error, refetch } = useWorkspace()
  const failure = error ? messageOf(error) : ''
  return (
    <>
      {failure && (
        <div className="warning-banner" role="alert">
          {failure}　<button onClick={() => void refetch()}>重新连接</button>
        </div>
      )}
      {space === undefined ? (
        <div className="loading">
          <Brand />
          正在连接工作台…
        </div>
      ) : space === null ? (
        <Account />
      ) : (
        <Shell key={space.user.email} data={space} />
      )}
    </>
  )
}

function Shell({ data }: { data: Workspace }) {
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
  const actions = useApplicationActions()
  const shared: CommonProps = {
    apps,
    user,
    notify,
    openApp: (app) => open({ kind: 'detail', id: app.id }),
    editActivity: (app, activity, date) => setEditor({ app, activity, date }),
    save: actions.save,
  }
  const create = () => open({ kind: 'new' })
  const read = (id?: string) => actions.read(id).catch((e) => notify(messageOf(e)))
  return (
    <div className="shell">
      <header className="shell-header">
        <div className="topbar">
          <Brand />
          <nav aria-label="主导航">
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
            className="header-icon"
            aria-label="从表格导入"
            title="从表格导入"
            onClick={() => setOverlay('import')}
          >
            <FileInput size={18} />
          </button>
          <button
            className="header-icon inbox-trigger"
            title="通知中心"
            aria-label="通知中心"
            onClick={() => setOverlay('inbox')}
          >
            <Bell size={19} />
            {unread > 0 && <i>{unread}</i>}
          </button>
          <Button type="primary" className="create-app" onClick={create}>
            <Plus size={17} />
            新增申请
          </Button>
          <button
            className="identity"
            aria-label={'账户设置 · ' + user.email}
            title={user.email}
            onClick={() => setPage('settings')}
          >
            {user.email[0].toUpperCase()}
          </button>
        </div>
      </header>
      <main className="shell-content">
        {page === 'apps' ? (
          <Applications
            {...shared}
            view={view}
            setView={setView}
            action={action}
            clearAction={() => setAction(null)}
            remove={actions.remove}
            openImport={() => setOverlay('import')}
            exportCsv={exportCsv}
            batch={actions.batch}
          />
        ) : page === 'settings' ? (
          <Settings {...data} notify={notify} />
        ) : (
          <Schedule {...shared} view={page} newApp={create} />
        )}
      </main>
      {overlay === 'import' && (
        <Transfer
          apps={apps}
          timezone={user.timezone}
          close={() => setOverlay(undefined)}
          apply={actions.apply}
          undo={actions.undo}
          notify={notify}
        />
      )}
      {overlay === 'search' && (
        <Modal
          centered
          open
          title="搜索全部申请"
          footer={null}
          onCancel={() => setOverlay(undefined)}
        >
          <div className="stack">
            <Input
              autoFocus
              allowClear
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
        <Modal centered open title="通知中心" footer={null} onCancel={() => setOverlay(undefined)}>
          <div className="shell-row">
            未读 {unread} 条
            <Button type="link" disabled={!unread} onClick={() => void read()}>
              全部标为已读
            </Button>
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
        <div className="shell-toast" role="status" aria-label="操作反馈">
          {toast}
        </div>
      )}
    </div>
  )
}

const queryClient = createQueryClient()
createRoot(document.getElementById('root')!).render(
  <ConfigProvider
    locale={zhCN}
    button={{ autoInsertSpace: false }}
    theme={{
      components: { Modal: { borderRadiusLG: 18 } },
      token: {
        colorPrimary: '#087b66',
        borderRadius: 9,
        controlHeight: 36,
        colorBorder: '#d9e3e4',
        colorTextPlaceholder: '#788b93',
        colorText: '#172b32',
        fontFamily: 'inherit',
      },
    }}
  >
    <QueryClientProvider client={queryClient}>
      <Root />
    </QueryClientProvider>
  </ConfigProvider>,
)
