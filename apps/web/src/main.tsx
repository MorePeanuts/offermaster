import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Alert,
  Avatar,
  Badge,
  Button,
  ConfigProvider,
  Empty,
  Input,
  Menu,
  Modal,
  Spin,
  Tooltip,
  message,
} from 'antd'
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
        <Alert
          banner
          type="error"
          title={failure}
          action={
            <Button size="small" onClick={() => void refetch()}>
              重新连接
            </Button>
          }
        />
      )}
      {space === undefined ? (
        <div className="loading">
          <Brand />
          <Spin />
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
  const [feedback, messageHolder] = message.useMessage({ maxCount: 1 })
  const unread = notices.filter((n) => !n.read).length
  const matches =
    overlay === 'search'
      ? filterApps(apps, { ...initialFilter, status: '', search: query }, user.timezone)
      : []
  const notify = useCallback(
    (msg: string) => {
      void feedback.open({
        key: 'feedback',
        content: (
          <span role="status" aria-label="操作反馈">
            {msg}
          </span>
        ),
      })
    },
    [feedback],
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
            <Menu
              mode="horizontal"
              disabledOverflow
              selectedKeys={[page]}
              items={pages.map(([key, name, Icon]) => ({
                key,
                icon: <Icon size={18} />,
                onClick: () => setPage(key),
                'aria-current': key === page ? 'page' : undefined,
                label: (
                  <>
                    {name}
                    {key === 'apps' && (
                      <Badge
                        className="nav-count"
                        showZero
                        count={apps.filter((a) => a.status !== 'closed').length}
                      />
                    )}
                  </>
                ),
              }))}
            />
          </nav>
          <Button
            type="text"
            className="search-trigger"
            aria-label="全局搜索"
            onClick={() => setOverlay('search')}
          >
            <Search size={16} />
            <span>搜索全部申请</span>
            <kbd>⌘ K</kbd>
          </Button>
          <Tooltip title="从表格导入">
            <Button
              type="text"
              className="header-icon"
              aria-label="从表格导入"
              icon={<FileInput size={18} />}
              onClick={() => setOverlay('import')}
            />
          </Tooltip>
          <Tooltip title="通知中心">
            <Button
              type="text"
              className="header-icon"
              aria-label="通知中心"
              onClick={() => setOverlay('inbox')}
            >
              <Badge size="small" count={unread} color="#c35431">
                <Bell size={19} />
              </Badge>
            </Button>
          </Tooltip>
          <Button type="primary" className="create-app" onClick={create}>
            <Plus size={17} />
            新增申请
          </Button>
          <Tooltip title={user.email}>
            <Button
              type="text"
              shape="circle"
              className="identity"
              aria-label={'账户设置 · ' + user.email}
              onClick={() => setPage('settings')}
            >
              <Avatar size={35}>{user.email[0].toUpperCase()}</Avatar>
            </Button>
          </Tooltip>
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
                <Button type="text" key={a.id} onClick={() => shared.openApp(a)}>
                  <b>
                    {a.company} · {a.role || a.type}
                  </b>
                  <small>
                    {a.plan} {a.status === 'closed' ? '已结束' : a.stage} {a.step}
                  </small>
                </Button>
              ))}
              {!matches.length && (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有找到匹配的申请" />
              )}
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
            {!notices.length && (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="暂无通知。到达提醒时间后，消息会显示在这里。"
              />
            )}
            {notices.map((n) => (
              <Button
                type="text"
                key={n.id}
                onClick={() => {
                  if (!n.read) void read(n.id)
                  const app = apps.find((a) => a.id === n.appId)
                  if (app) shared.openApp(app)
                }}
              >
                {n.read ? (
                  n.title
                ) : (
                  <b>
                    <Badge status="processing" /> {n.title}
                  </b>
                )}
                <small>{new Date(n.at).toLocaleString('zh-CN', { timeZone: user.timezone })}</small>
              </Button>
            ))}
          </div>
        </Modal>
      )}
      {editor && <ActivityEditor {...shared} {...editor} close={() => setEditor(undefined)} />}
      {messageHolder}
    </div>
  )
}

const queryClient = createQueryClient()
createRoot(document.getElementById('root')!).render(
  <ConfigProvider
    locale={zhCN}
    button={{ autoInsertSpace: false }}
    theme={{
      components: {
        Modal: { borderRadiusLG: 18 },
        Message: { zIndexPopup: 2000 },
        Menu: { activeBarHeight: 3, itemColor: '#52636a' },
        Segmented: { itemSelectedColor: '#087b66', trackBg: '#e9eeef' },
        Table: { headerBg: '#f1f5f6', rowSelectedBg: '#f2faf7', rowHoverBg: '#f9fbfb' },
        Tag: { defaultBg: '#f1f5f6', defaultColor: '#536670' },
      },
      token: {
        colorPrimary: '#087b66',
        colorLink: '#087b66',
        colorLinkHover: '#065748',
        colorInfo: '#087b66',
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
