import { useState } from 'react'
import { Button, Card, Empty, Popover, Tag } from 'antd'
import { AlarmClock, CalendarClock, ChevronDown, MessageSquareText, TimerReset } from 'lucide-react'
import { nextAction, followUp, targetMs, type Entry } from '@offermaster/domain'
import type { Activity, Application } from '@offermaster/contracts'
import type { DateTime } from 'luxon'
import type { ScheduleProps } from '../props'
import { CalendarPicker, confirmPicker, pickerValue } from '../controls'
import { activityText } from './logic'

type Context = {
  entries: Entry[]
  apps: Application[]
  conflicts: (item: Activity, owner: string) => string[]
  now: DateTime
}
export function attentionItems({ entries, apps, conflicts, now }: Context) {
  const pending = entries.filter((e) => e.item.status === 'pending')
  const active = apps.filter((app) => app.status === 'active')
  const deadlines = pending.filter(
    ({ item }) =>
      ['deadline', 'window'].includes(item.kind) &&
      targetMs(item) <= now.plus({ hours: 48 }).toMillis(),
  )
  const collisions = pending.filter((e) => conflicts(e.item, e.app.id).length)
  const unscheduled = active.filter(
    (app) =>
      [
        '待确认面试时间',
        '待确认测评或材料要求',
        '待补时间',
        '待确认录用意向',
        '待协商待遇',
        '待回复录用意向',
      ].includes(nextAction(app, now.toMillis())) &&
      !app.activities.some(
        (a) =>
          a.status === 'pending' &&
          a.kind !== 'followup' &&
          a.stepId === app.steps.find((s) => s.primary)?.id,
      ),
  )
  const idle = active
    .filter((app) => nextAction(app, now.toMillis()) === '建议跟进')
    .sort((a, b) => (a.progressAt ?? a.updatedAt).localeCompare(b.progressAt ?? b.updatedAt))
  return { deadlines, collisions, unscheduled, idle }
}

function FollowButton({
  app,
  now,
  props,
}: {
  app: Application
  now: DateTime
  props: ScheduleProps
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [date, setDate] = useState(now.plus({ days: 1 }).toISODate()!)
  async function schedule() {
    if (busy || !date) return
    setBusy(true)
    try {
      await props.save(followUp(app, date, props.user.timezone), app, '安排跟进')
      props.notify('已安排 ' + date + ' 跟进')
      setOpen(false)
    } catch (err) {
      props.notify((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover
      trigger="click"
      open={open}
      onOpenChange={setOpen}
      title="跟进日期 · 当地 09:00 提醒"
      content={
        <div className="sc-wrap">
          <CalendarPicker
            aria-label="安排跟进日期"
            format="yyyy-MM-dd"
            onKeyDown={confirmPicker}
            disabledDate={(d) => d.toISODate()! < now.toISODate()!}
            value={pickerValue(date)}
            onChange={(d) => setDate(d?.toISODate() ?? '')}
          />
          <Button type="primary" loading={busy} disabled={!date} onClick={schedule}>
            确认安排
          </Button>
        </div>
      }
    >
      <Button size="small">安排跟进</Button>
    </Popover>
  )
}

export function Attention({ props, ...context }: Context & { props: ScheduleProps }) {
  const { now } = context
  const groups = attentionItems(context)
  const [filter, setFilter] = useState<keyof typeof groups>()
  const keys = [
    ['deadlines', '临近或已过期', AlarmClock],
    ['collisions', '冲突日程', CalendarClock],
    ['unscheduled', '待补时间', MessageSquareText],
    ['idle', '建议跟进', TimerReset],
  ] as const
  const list = filter ? groups[filter] : []
  return (
    <section className="sc-attention" aria-label="需要处理">
      <div className="sc-counts">
        {keys.map(([key, label, Icon]) => (
          <Button
            key={key}
            type="text"
            aria-expanded={key === filter}
            onClick={() => setFilter(key === filter ? undefined : key)}
            data-risk={groups[key].length > 0 && (key === 'collisions' || key === 'deadlines')}
          >
            <Icon size={17} />
            {label}
            <strong>{groups[key].length}</strong>
            <ChevronDown size={14} />
          </Button>
        ))}
      </div>
      {filter && (
        <Card
          size="small"
          title={
            filter === 'deadlines'
              ? '48 小时内截止或已逾期的任务与测评'
              : keys.find(([key]) => key === filter)?.[1]
          }
          className="sc-attention-panel"
        >
          {!list.length && (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂时没有需要处理的事项" />
          )}
          {list.map((entry) => {
            const app = 'app' in entry ? entry.app : entry
            const item = 'item' in entry ? entry.item : undefined
            return (
              <div className="sc-split sc-attention-row" key={app.id + (item?.id ?? '')}>
                <div>
                  <Button type="link" className="sc-link" onClick={() => props.openApp(app)}>
                    {app.company} · {app.role || app.type}
                  </Button>{' '}
                  <Tag variant="filled">{item?.title ?? (app.step || app.stage)}</Tag>
                  <div className="sc-small">
                    {item
                      ? activityText(item, props.user.timezone)
                      : filter === 'idle'
                        ? '已等待 ' +
                          Math.floor(
                            (now.toMillis() - Date.parse(app.progressAt ?? app.updatedAt)) /
                              86400000,
                          ) +
                          ' 天'
                        : nextAction(app, now.toMillis())}
                  </div>
                </div>
                {filter === 'idle' ? (
                  <FollowButton app={app} now={now} props={props} />
                ) : (
                  <Button
                    size="small"
                    onClick={() =>
                      props.editActivity(
                        app,
                        item,
                        undefined,
                        item
                          ? undefined
                          : app.stage === '录用 / 决策'
                            ? 'deadline'
                            : app.stage === '测评 / 材料'
                              ? 'window'
                              : 'event',
                      )
                    }
                  >
                    {item ? '核对时间' : '补充日程'}
                  </Button>
                )}
              </div>
            )
          })}
        </Card>
      )}
    </section>
  )
}
