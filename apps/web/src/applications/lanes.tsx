import { useState } from 'react'
import { ArrowRightLeft, CalendarClock, CalendarPlus, Plus } from 'lucide-react'
import { stages, type Application, type Stage } from '@offermaster/contracts'
import { targetMs } from '@offermaster/domain'
import type { BoardProps } from '../props'
import { activityText } from '../schedule/logic'
import { move, statuses, upcoming } from './logic'

export function Avatar({ name }: { name: string }) {
  const hue = name.codePointAt(0) || 0
  return (
    <span aria-hidden="true" className={'om-avatar color-' + (hue % 6)}>
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  )
}

export function NextAction({ app, zone }: { app: Application; zone: string }) {
  const [next, ...more] = upcoming(app)
  if (!next)
    return (
      <span className="om-toned">
        {app.status === 'closed' ? app.result || '已结束' : app.waiting || '暂无日程'}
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
  show: (a: Application) => void
  add: (stage: Stage) => void
}

export function Lanes({ apps, user, save, notify, editActivity, show, add }: Props) {
  const [moving, setMoving] = useState('')
  const [dragging, setDragging] = useState<Application>()
  const [over, setOver] = useState<Stage>()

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
    <div className="om-lanes">
      {stages.map((stage, i) => {
        const list = apps.filter((a) => a.stage === stage)
        return (
          <section
            key={stage}
            aria-label={stage}
            className={'om-lane lane-' + i + (over === stage ? ' over' : '')}
            onDragOver={(event) => {
              if (!dragging || dragging.stage === stage) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setOver(stage)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(undefined)
            }}
            onDrop={(e) => {
              if (!dragging) return
              e.preventDefault()
              void changeStage(dragging, stage)
              setOver(undefined)
              setDragging(undefined)
            }}
          >
            <div className="om-lane-head">
              <i />
              <h2>{stage}</h2>
              <span>{list.length}</span>
              <button
                className="om-icon"
                aria-label={'在' + stage + '阶段新增申请'}
                onClick={() => add(stage)}
              >
                <Plus size={17} />
              </button>
            </div>
            {list.map((a) => {
              const closed = a.status === 'closed'
              const hasNext = a.activities.some((act) => act.status === 'pending')
              return (
                <article
                  key={a.id}
                  className={'om-ticket' + (dragging?.id === a.id ? ' dragging' : '')}
                  draggable={!closed && !moving}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', a.id)
                    e.dataTransfer.effectAllowed = 'move'
                    setDragging(a)
                  }}
                  onDragEnd={() => {
                    setDragging(undefined)
                    setOver(undefined)
                  }}
                >
                  <button type="button" className="om-ticket-main" onClick={() => show(a)}>
                    <span className="om-card-title">
                      <Avatar name={a.company} />
                      <span>
                        <strong>{a.company}</strong>
                        <span>{a.role || a.plan || a.city || a.type}</span>
                      </span>
                    </span>
                    <span className="om-badges">
                      {a.status !== 'active' && (
                        <span>{(closed && a.result) || statuses[a.status]}</span>
                      )}
                      <span>{a.type}</span>
                      {a.step && <span className="om-step">{a.step}</span>}
                      {hasNext && a.waiting && <span>{a.waiting}</span>}
                    </span>
                  </button>
                  <div className="om-card-actions">
                    <button
                      onClick={() => (hasNext || closed ? show(a) : editActivity(a))}
                      title={hasNext || closed ? '查看申请' : '添加日程'}
                    >
                      {hasNext ? (
                        <CalendarClock size={14} />
                      ) : (
                        !closed && <CalendarPlus size={14} />
                      )}
                      <NextAction app={a} zone={user.timezone} />
                    </button>
                    {!closed && (
                      <label title="切换阶段" className="om-move">
                        <ArrowRightLeft size={14} />
                        <select
                          aria-label={a.company + ' 切换阶段'}
                          value={a.stage}
                          disabled={!!moving}
                          onChange={(e) => void changeStage(a, e.target.value as Stage)}
                        >
                          {stages.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </article>
              )
            })}
            {!list.length && (
              <button className="om-empty-lane" onClick={() => add(stage)}>
                <Plus size={14} />
                添加申请
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}
