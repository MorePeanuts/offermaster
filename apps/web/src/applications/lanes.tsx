import { DateTime } from 'luxon'
import { Avatar as AntAvatar, Badge, Button, Card, Dropdown, Tag } from 'antd'
import { useState, type ReactNode } from 'react'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { ArrowRightLeft, CalendarClock, CalendarPlus, Plus } from 'lucide-react'
import { stages, type Application, type Stage } from '@offermaster/contracts'
import { nextAction, targetMs } from '@offermaster/domain'
import type { BoardProps } from '../props'
import { activityText } from '../schedule/logic'
import { identifyingDetails, move, statuses, upcoming } from './logic'

export function Avatar({ name }: { name: string }) {
  const hue = name.codePointAt(0) || 0
  return (
    <AntAvatar shape="square" aria-hidden="true" className={'om-avatar color-' + (hue % 6)}>
      {Array.from(name)[0]?.toUpperCase()}
    </AntAvatar>
  )
}

export function NextAction({
  app,
  zone,
  card,
}: {
  app: Application
  zone: string
  card?: boolean
}) {
  const [next, ...more] = upcoming(app)
  if (!next)
    return (
      <span className="om-toned">
        {app.status === 'closed'
          ? app.result || '已结束'
          : (card && nextAction(app, Date.now())) || '暂无日程'}
      </span>
    )
  const when = activityText(next, zone)
  const urgent = !next.dateOnly && targetMs(next) < Date.now() + 24 * 60 * 60 * 1000
  return (
    <span className={'om-next' + (urgent ? ' urgent' : '')} title={when + ' · ' + next.title}>
      <span>
        {when} · {next.title}
      </span>
      {more.length > 0 && <small>+{more.length}</small>}
    </span>
  )
}

interface Props extends BoardProps {
  duplicates: Set<string>
  show: (a: Application) => void
  add: (stage: Stage) => void
}

export function Lanes({ duplicates, apps, user, save, notify, editActivity, show, add }: Props) {
  const [moving, setMoving] = useState('')
  const [dragging, setDragging] = useState<Application>()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 240, tolerance: 7 } }),
  )

  async function changeStage(app: Application, stage: Stage) {
    if (moving || stage === app.stage || app.status === 'closed') return
    setMoving(app.id)
    try {
      await save(move(app, stage), app, '移至' + stage)
      notify('已移至「' + stage + '」')
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setMoving('')
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      accessibility={{
        screenReaderInstructions: {
          draggable: '使用卡片下方的切换阶段菜单移动申请。',
        },
        announcements: {
          onDragStart: () => '已选中申请卡片',
          onDragOver: ({ over }) => (over ? '目标阶段：' + over.id : '请选择目标阶段'),
          onDragEnd: () => '拖动结束',
          onDragCancel: () => '已取消移动',
        },
      }}
      onDragStart={({ active }) => setDragging(apps.find((a) => a.id === active.id))}
      onDragCancel={() => setDragging(undefined)}
      onDragEnd={({ over }) => {
        // Keep the version from drag start, even if a poll refreshed the board in the meantime.
        const stage = stages.find((s) => s === over?.id)
        if (stage && dragging) void changeStage(dragging, stage)
        setDragging(undefined)
      }}
    >
      <div className="om-lanes">
        {stages.map((stage) => {
          const list = apps.filter((a) => a.stage === stage)
          return (
            <Lane stage={stage} key={stage} count={list.length} add={add} origin={dragging?.stage}>
              {list.map((a) => (
                <Ticket
                  key={a.id}
                  app={a}
                  duplicate={duplicates.has(a.id)}
                  user={user}
                  moving={!!moving}
                  changeStage={changeStage}
                  editActivity={editActivity}
                  show={show}
                />
              ))}
            </Lane>
          )
        })}
      </div>
    </DndContext>
  )
}

interface LaneProps {
  stage: Stage
  origin?: Stage
  count: number
  add: Props['add']
  children: ReactNode
}

function Lane({ stage, origin, count, add, children }: LaneProps) {
  const { isOver, setNodeRef } = useDroppable({ id: stage })
  return (
    <section
      ref={setNodeRef}
      aria-label={stage}
      className={
        'om-lane lane-' +
        stages.indexOf(stage) +
        (!count ? ' is-empty' : '') +
        (isOver && origin !== stage ? ' over' : '')
      }
    >
      <div className="om-lane-head">
        <Badge color="var(--om-accent)" />
        <h2>{stage}</h2>
        <span>{count}</span>
        <Button
          type="text"
          size="small"
          className="om-icon"
          aria-label={'在' + stage + '阶段新增申请'}
          onClick={() => add(stage)}
        >
          <Plus size={17} />
        </Button>
      </div>
      {children}
      {!count && (
        <Button type="dashed" className="om-empty-lane" onClick={() => add(stage)}>
          <Plus size={14} />
          添加申请
        </Button>
      )}
    </section>
  )
}

interface TicketProps extends Pick<Props, 'user' | 'show' | 'editActivity'> {
  app: Application
  duplicate: boolean
  moving: boolean
  changeStage: (app: Application, stage: Stage) => Promise<void>
}

function Ticket({ duplicate, app: a, user, moving, changeStage, editActivity, show }: TicketProps) {
  const closed = a.status === 'closed'
  const waiting = nextAction(a, Date.now())
  const days = Math.floor(
    DateTime.now()
      .setZone(user.timezone)
      .startOf('day')
      .diff(
        DateTime.fromISO(a.progressAt ?? a.updatedAt, { zone: user.timezone }).startOf('day'),
        'days',
      ).days,
  )
  const showAge =
    days > 0 && a.status === 'active' && (waiting.startsWith('等待') || waiting === '建议跟进')
  const hasNext = a.activities.some((act) => act.status === 'pending')
  // Only the card body starts a drag. The action row remains keyboard- and touch-operable.
  const { listeners, setNodeRef, setActivatorNodeRef, isDragging, transform } = useDraggable({
    id: a.id,
    disabled: closed || moving,
  })
  return (
    <article
      ref={setNodeRef}
      className={'om-ticket' + (isDragging ? ' dragging' : '')}
      style={{ transform: CSS.Translate.toString(transform) }}
    >
      <Card size="small" styles={{ body: { padding: 0 } }}>
        <Button
          ref={setActivatorNodeRef}
          {...listeners}
          type="text"
          data-movable={listeners ? '' : undefined}
          className="om-ticket-main"
          onClick={() => show(a)}
        >
          <span className="om-card-title">
            <Avatar name={a.company} />
            <span>
              <strong>{a.company}</strong>
              <span>{a.role || a.plan || a.city || a.type}</span>
            </span>
          </span>
          {duplicate && <small>{identifyingDetails(a, user.timezone)}</small>}
          <span className="om-badges">
            {a.status !== 'active' && (
              <Tag variant="filled">{(closed && a.result) || statuses[a.status]}</Tag>
            )}
            <Tag variant="filled">{a.type}</Tag>
            {a.step && (
              <Tag variant="filled" color="cyan">
                {a.step}
              </Tag>
            )}
            {showAge && (
              <Tag variant="filled" color={days >= 7 ? 'orange' : undefined}>
                已等 {days} 天
              </Tag>
            )}
            {hasNext && waiting && <Tag variant="filled">{waiting}</Tag>}
          </span>
        </Button>
        <div className="om-card-actions">
          <Button
            type="text"
            onClick={() => (hasNext || closed ? show(a) : editActivity(a))}
            title={hasNext || closed ? '查看申请' : '添加日程'}
          >
            {hasNext ? <CalendarClock size={14} /> : !closed && <CalendarPlus size={14} />}
            <NextAction card app={a} zone={user.timezone} />
          </Button>
          {!closed && (
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              disabled={moving}
              menu={{
                selectable: true,
                selectedKeys: [a.stage],
                items: stages.map((stage) => ({ key: stage, label: stage })),
                onClick: ({ key }) => void changeStage(a, key as Stage),
              }}
            >
              <Button
                className="om-move"
                type="text"
                size="small"
                aria-label={a.company + ' 切换阶段'}
                title={'切换阶段 · ' + a.stage}
                icon={<ArrowRightLeft size={15} />}
                disabled={moving}
              />
            </Dropdown>
          )}
        </div>
      </Card>
    </article>
  )
}
