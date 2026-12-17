import { Attention } from './attention'
import { fixedSession } from '@offermaster/domain'
import { ProgressDialog } from '../applications/progress'
import { Avatar, Button, Calendar, Card, Collapse, Empty, Segmented, Tag } from 'antd'
import luxon from '@rc-component/picker/generate/luxon'
import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Flag,
  Hourglass,
  Plus,
  TimerReset,
} from 'lucide-react'
import { DateTime } from 'luxon'
import type { Activity } from '@offermaster/contracts'
import type { ScheduleProps } from '../props'
import { zoneLabel } from './dates'
import {
  conflictChecker,
  dateSpan,
  entriesOf,
  kindLabels,
  postpone,
  replaceActivity,
  section,
  statusLabels,
  activityText,
  type Entry,
} from './logic'
import './schedule.css'

export { ActivityEditor } from './editor'

const MonthCalendar = Calendar.generateCalendar<DateTime>(luxon)

const icons = { event: Clock3, window: Hourglass, deadline: Flag, followup: TimerReset }

function keyOf({ app, item }: Entry) {
  return app.id + ':' + item.id
}

function titleRange(item: Activity, zone: string) {
  const format = (value: string) =>
    DateTime.fromISO(value, { zone }).toFormat(item.dateOnly ? 'M/d' : 'M/d HH:mm')
  const end = item.end ? DateTime.fromISO(item.end, { zone }) : null
  const sameDay =
    end && !item.dateOnly && DateTime.fromISO(item.start, { zone }).hasSame(end, 'day')
  return (
    format(item.start) + (end ? ' – ' + (sameDay ? end.toFormat('HH:mm') : format(item.end!)) : '')
  )
}

type Actions = {
  row: (entry: Entry) => React.ReactNode
  entries: Entry[]
  now: DateTime
}

export function Schedule(props: ScheduleProps) {
  const { apps, view, editActivity, openApp, newApp, notify, user } = props
  const [tick, setTick] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<Entry>()
  const [day, setDay] = useState('')
  const now = DateTime.fromMillis(tick, { zone: user.timezone }).setLocale('zh-CN')
  const calendar = view === 'calendar'
  const entries = useMemo(() => entriesOf(apps), [apps])
  const conflicts = useMemo(
    () => conflictChecker(entries, user.timezone, tick),
    [entries, user.timezone, tick],
  )
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  function add(date?: string) {
    const app = apps.find((a) => a.status === 'active') || apps[0]
    if (app) editActivity(app, undefined, date)
    else newApp()
  }
  async function delay({ app, item }: Entry) {
    const update = postpone(item, now)
    setBusy(true)
    try {
      const label = '延后跟进'
      await props.save(
        replaceActivity(app, update),
        app,
        (label + ' · ' + item.title).slice(0, 200),
      )
      notify('已延至 ' + activityText(update, user.timezone))
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function row(entry: Entry) {
    const { app, item } = entry
    const Icon = icons[item.kind]
    const pending = item.status === 'pending'
    const alerts = conflicts(item, app.id)
    const hasLink = /^https?:\/\//i.test(item.url)
    return (
      <article className="sc-row" key={keyOf(entry)}>
        <Avatar
          size={36}
          shape="square"
          className={'sc-symbol sc-' + item.kind}
          icon={<Icon size={17} />}
        />
        <div className="sc-facts">
          <div className="sc-summary">
            <div className="sc-wrap">
              <Button
                type="link"
                className="sc-link sc-title"
                onClick={() => editActivity(app, item)}
              >
                {item.title}
              </Button>
              <Tag variant="filled" className={'sc-pill sc-' + item.kind}>
                {kindLabels[item.kind]}
              </Tag>
              {app.status === 'closed' && <Tag>申请已结束</Tag>}
              {!pending && <span className="sc-small">{statusLabels[item.status]}</span>}
            </div>
            <Button type="link" className="sc-link sc-org" onClick={() => openApp(app)}>
              {app.company}
              {app.role && ' · ' + app.role}
              <ChevronRight size={13} />
            </Button>
            {alerts.map((message, i) => (
              <div key={i} className="sc-risk">
                {message}
              </div>
            ))}
          </div>
          <div className="sc-timing">
            <div className="sc-time">{titleRange(item, user.timezone)}</div>
            {item.duration && (
              <div className="sc-important">{activityText(item, user.timezone)}</div>
            )}
            {!item.dateOnly && user.timezone !== item.timezone && (
              <div className="sc-small">
                {zoneLabel(item.timezone)} {titleRange(item, item.timezone)}
              </div>
            )}
          </div>
          {pending && (
            <div className="sc-wrap sc-actions">
              {(item.kind === 'followup' || hasLink) && (
                <div className="sc-wrap sc-options">
                  {item.kind === 'followup' && (
                    <Button
                      type="link"
                      className="sc-link"
                      disabled={busy}
                      onClick={() => delay(entry)}
                    >
                      <TimerReset size={14} />
                      延后一天
                    </Button>
                  )}
                  {hasLink && (
                    <Button
                      type="link"
                      className="sc-link"
                      target="_blank"
                      rel="noreferrer"
                      href={item.url}
                    >
                      <ExternalLink size={14} />
                      打开链接
                    </Button>
                  )}
                </div>
              )}
              <Button
                type="link"
                className="sc-link"
                disabled={busy}
                onClick={() => setProgress(entry)}
              >
                <Check size={15} />
                完成
              </Button>
              <Button
                type="link"
                className="sc-link sc-org"
                onClick={() => editActivity(app, item)}
              >
                编辑
              </Button>
            </div>
          )}
        </div>
      </article>
    )
  }

  const context = { entries, row, now }
  return (
    <section className="sc-layout">
      <div className="sc-split sc-head">
        <div>
          <h1>{calendar ? '日历' : '工作台'}</h1>
          <p className="sc-small">
            {now.toFormat('M 月 d 日 cccc')} · {zoneLabel(user.timezone)}
          </p>
        </div>
        <Button type="primary" onClick={() => add(calendar ? day || now.toISODate()! : undefined)}>
          <Plus size={16} />
          {apps.length ? '新增日程' : '创建第一份申请'}
        </Button>
      </div>
      {progress && (
        <ProgressDialog
          {...progress}
          apps={props.apps}
          user={user}
          notify={notify}
          close={() => setProgress(undefined)}
        />
      )}
      {calendar ? (
        <ScheduleCalendar {...context} day={day} select={setDay} />
      ) : (
        <>
          <Attention apps={apps} entries={entries} props={props} now={now} conflicts={conflicts} />
          <Dashboard {...context} />
        </>
      )}
    </section>
  )
}

function ScheduleCard({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="sc-card" title={<h2>{title}</h2>} styles={{ body: { padding: 0 } }}>
      {children}
    </Card>
  )
}

function Dashboard({ entries, row, now }: Actions) {
  const pending = entries.filter((e) => e.item.status === 'pending')
  const groups = {
    late: '逾期待处理',
    ongoing: '进行中',
    today: '今天',
    week: '未来 7 天',
    later: '稍后',
  }
  const [follow, setFollow] = useState(false)
  const display = pending.filter((e) => !follow || e.item.kind === 'followup')

  const byDay = new Map<string, Entry[]>()
  for (const entry of display) {
    const key = section(entry.item, now)
    if (!byDay.has(key)) byDay.set(key, [])
    byDay.get(key)!.push(entry)
  }
  const history = entries
    .filter((e) => e.item.status !== 'pending' && (!follow || e.item.kind === 'followup'))
    .reverse()
  return (
    <>
      <Segmented
        className="sc-filters"
        aria-label="日程筛选"
        value={follow ? 'followup' : 'all'}
        onChange={(v) => setFollow(v === 'followup')}
        options={[
          { value: 'all', icon: <CalendarDays size={15} />, label: '全部安排 · ' + pending.length },
          {
            value: 'followup',
            icon: <TimerReset size={15} />,
            label: '跟进 · ' + pending.filter((e) => e.item.kind === 'followup').length,
          },
        ]}
      />
      <div className="sc-dashboard">
        {(Object.keys(groups) as (keyof typeof groups)[]).map((key) => {
          const list = byDay.get(key) || []
          if (!list.length && (key !== 'today' || display.length > 0)) return null
          return (
            <ScheduleCard
              key={key}
              title={
                <>
                  <strong className={key === 'late' ? 'sc-risk' : ''}>{groups[key]}</strong>
                  <Tag variant="filled">{list.length}</Tag>
                </>
              }
            >
              {list.length ? (
                list.map(row)
              ) : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={follow ? '今天没有待跟进的事项' : '今天暂无待办'}
                />
              )}
            </ScheduleCard>
          )
        })}
        {history.length > 0 && (
          <Collapse
            className="sc-history"
            items={[
              {
                key: 'history',
                label: '已完成和已取消 · ' + history.length,
                children: history.map(row),
              },
            ]}
          />
        )}
      </div>
    </>
  )
}

function ScheduleCalendar({
  entries,
  row,
  now,
  day,
  select,
}: Actions & { day: string; select: (d: string) => void }) {
  const zone = now.zoneName!
  const selected = day ? DateTime.fromISO(day, { zone, locale: 'zh-CN' }) : now
  const spans = useMemo(
    () =>
      entries
        .filter((e) => e.item.status !== 'cancelled')
        .map((entry) => ({ entry, span: dateSpan(fixedSession(entry.item), zone) }))
        .sort(
          (a, b) => Number(a.entry.item.status === 'done') - Number(b.entry.item.status === 'done'),
        ),
    [entries, zone],
  )
  const onDate = (d: string) =>
    spans.filter(({ span: [first, last] }) => first <= d && d <= last).map((e) => e.entry)
  const today = now.toISODate()!
  const value = selected.toISODate()!
  const chosen = onDate(value)
  return (
    <div className="sc-calendar">
      <Card className="sc-card" styles={{ body: { padding: 0 } }}>
        <MonthCalendar
          className="sc-grid"
          value={selected}
          onSelect={(d) => select(d.toISODate()!)}
          headerRender={() => (
            <div className="sc-split sc-month">
              <h2>{selected.toFormat('yyyy 年 M 月')}</h2>
              <div className="sc-wrap">
                <Button
                  size="small"
                  aria-label="上个月"
                  onClick={() => select(selected.minus({ months: 1 }).toISODate()!)}
                >
                  <ChevronLeft size={16} />
                </Button>
                <Button size="small" onClick={() => select('')}>
                  今天
                </Button>
                <Button
                  size="small"
                  aria-label="下个月"
                  onClick={() => select(selected.plus({ months: 1 }).toISODate()!)}
                >
                  <ChevronRight size={16} />
                </Button>
              </div>
            </div>
          )}
          fullCellRender={(d) => {
            const date = d.toISODate()!
            const items = onDate(date)
            return (
              <Button
                type="text"
                className={'sc-day' + (d.month !== selected.month ? ' sc-dim' : '')}
                aria-current={date === today ? 'date' : undefined}
                aria-pressed={date === value}
                aria-label={date + '，' + items.length + ' 项日程'}
              >
                <strong>{d.day}</strong>
                <span className="sc-markers">
                  {items.slice(0, 2).map((entry) => (
                    <span
                      key={keyOf(entry)}
                      className={'sc-marker sc-' + entry.item.kind}
                      title={
                        entry.app.company +
                        ' · ' +
                        entry.item.title +
                        ' · ' +
                        activityText(entry.item, zone)
                      }
                      data-done={entry.item.status === 'done'}
                    >
                      {!entry.item.dateOnly &&
                        (entry.item.kind === 'event' || entry.item.reservedAt) &&
                        DateTime.fromISO(entry.item.reservedAt ?? entry.item.start, {
                          zone,
                        }).toFormat('HH:mm') + ' '}
                      {entry.app.company} · {entry.item.title}
                    </span>
                  ))}
                  {items.length > 2 && <small>+{items.length - 2}</small>}
                </span>
              </Button>
            )
          }}
        />
        <div className="sc-wrap sc-legend">
          {(Object.keys(kindLabels) as Activity['kind'][]).map((k) => {
            const Icon = icons[k]
            return (
              <Tag variant="filled" className={'sc-pill sc-' + k} key={k} icon={<Icon size={13} />}>
                {kindLabels[k]}
              </Tag>
            )
          })}
        </div>
      </Card>
      <aside>
        <ScheduleCard
          title={
            <>
              <CalendarPlus size={17} /> {selected.toFormat('M 月 d 日 ccc')}{' '}
              <Tag variant="filled">{chosen.length}</Tag>
            </>
          }
        >
          {chosen.length ? (
            chosen.map(row)
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当天没有安排" />
          )}
        </ScheduleCard>
      </aside>
    </div>
  )
}
