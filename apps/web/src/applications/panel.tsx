import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  ChevronRight,
  ExternalLink,
  History,
  PencilLine,
  Trash2,
  X,
} from 'lucide-react'
import { DateTime } from 'luxon'
import type { Application, Draft, HistoryItem } from '@offermaster/contracts'
import type { BoardProps } from '../props'
import { activityText, statusLabels } from '../schedule/logic'
import { closeDraft, fieldLabels, results, safeLink, statuses, upcoming } from './logic'
import { Editor } from './editor'
import { Avatar } from './lanes'

interface Props extends BoardProps {
  app?: Application
  initial: Partial<Draft>
  onDismiss: () => void
  onCreated: (a: Application) => void
}

type Mode =
  | { kind: 'view' }
  | { kind: 'edit'; base?: Application }
  | { kind: 'finish' | 'delete'; base: Application }
  | { kind: 'restore'; base: Application; entry: HistoryItem }

const titles = {
  view: '申请详情',
  edit: '编辑申请',
  finish: '结束申请',
  delete: '永久删除',
  restore: '恢复历史版本',
}

export function ApplicationPanel(props: Props) {
  const { app, apps, initial, onDismiss, onCreated, notify, user, save, remove } = props
  const [mode, setMode] = useState<Mode>(app ? { kind: 'view' } : { kind: 'edit' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const base = mode.kind === 'view' ? app : mode.base
  const title = app ? titles[mode.kind] : '新增申请'

  useEffect(() => {
    const body = document.body
    const overflow = body.style.overflow
    body.style.overflow = 'hidden'
    return () => {
      body.style.overflow = overflow
    }
  }, [])

  useEffect(() => {
    panel.current?.scrollTo(0, 0)
    if (mode.kind !== 'edit') panel.current?.focus()
  }, [mode.kind])

  function go(next: Mode) {
    setError('')
    setMode(next)
  }
  function back() {
    if (busy) return
    if (mode.kind === 'view' || !app) onDismiss()
    else go({ kind: 'view' })
  }
  async function apply(draft: Draft, label: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const updated = await save(draft, base, label)
      if (!base) onCreated(updated)
      else {
        go({ kind: 'view' })
        notify('已保存')
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function deleteApp(a: Application) {
    if (busy) return
    setBusy(true)
    try {
      await remove(a)
      onDismiss()
      notify('已删除申请')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className="om-veil om-apps"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && mode.kind === 'view' && !busy) onDismiss()
      }}
    >
      <div
        role="dialog"
        aria-label={title}
        aria-modal="true"
        tabIndex={-1}
        className="om-panel"
        ref={panel}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            back()
          }
          if (e.key !== 'Tab') return
          const controls = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              'button:not(:disabled), input, select, textarea, summary, a[href]',
            ),
          ).filter((c) => c.getClientRects().length)
          if (e.shiftKey && (e.target === controls[0] || e.target === panel.current)) {
            e.preventDefault()
            controls.at(-1)?.focus()
          } else if (!e.shiftKey && e.target === controls.at(-1)) {
            e.preventDefault()
            controls[0]?.focus()
          }
        }}
      >
        <header className="om-panel-head">
          {app && mode.kind !== 'view' && (
            <button className="om-icon" aria-label="返回详情" onClick={back}>
              <ArrowLeft size={18} />
            </button>
          )}
          <h2>{title}</h2>
          <button aria-label="关闭" className="om-icon" disabled={busy} onClick={onDismiss}>
            <X size={19} />
          </button>
        </header>
        {error && (
          <div role="alert" className="om-error">
            {error}
          </div>
        )}
        {mode.kind === 'edit' && (
          <Editor
            apps={apps}
            initial={mode.base || initial}
            creating={!mode.base}
            busy={busy}
            submit={(d) => void apply(d, mode.base ? '编辑申请信息' : '新增申请')}
            cancel={back}
          />
        )}
        {mode.kind === 'view' && app && (
          <Details
            {...props}
            app={app}
            go={go}
            busy={busy}
            apply={(d, label) => void apply(d, label)}
          />
        )}
        {mode.kind === 'finish' && (
          <Finish
            app={mode.base}
            zone={user.timezone}
            busy={busy}
            submit={(d) => void apply(d, '结束申请 · ' + d.result)}
            cancel={back}
          />
        )}
        {mode.kind === 'restore' && (
          <div className="om-section">
            <h3>恢复到版本 {mode.entry.version}</h3>
            <p>
              以下内容及日程提醒将恢复到此版本，当前记录仍可在历史中查看。已发送的邮件无法撤回。
            </p>
            <Summary snapshot={mode.entry.snapshot} zone={user.timezone} />
            <div className="om-submit">
              <button className="om-button" disabled={busy} onClick={back}>
                取消
              </button>
              <button
                className="om-button primary"
                disabled={busy}
                onClick={() => void apply(mode.entry.snapshot, '恢复至版本 ' + mode.entry.version)}
              >
                确认恢复
              </button>
            </div>
          </div>
        )}
        {mode.kind === 'delete' && (
          <div className="om-section">
            <h3>
              永久删除「{mode.base.company} · {mode.base.role || mode.base.type}」？
            </h3>
            <p>
              这会一并移除全部日程、提醒与历史，删除后无法找回。如需保留历史，请改用「结束申请」。
            </p>
            <div className="om-submit">
              <button className="om-button" disabled={busy} onClick={back}>
                取消
              </button>
              <button
                className="om-button danger"
                disabled={busy}
                onClick={() => void deleteApp(mode.base)}
              >
                确认永久删除
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

function Details({
  app,
  user,
  editActivity,
  history,
  go,
  apply,
  busy,
}: Props & {
  app: Application
  go: (mode: Mode) => void
  apply: (d: Draft, label: string) => void
  busy: boolean
}) {
  const [timeline, setTimeline] = useState<HistoryItem[]>()
  const [error, setError] = useState('')
  const load = useRef(history)
  load.current = history
  useEffect(() => {
    let mounted = true
    setTimeline(undefined)
    setError('')
    load
      .current(app.id)
      .then((items) => {
        if (mounted) setTimeline([...items].sort((a, b) => b.version - a.version))
      })
      .catch((err) => {
        if (mounted) setError(err.message)
      })
    return () => {
      mounted = false
    }
  }, [app.id, app.version])

  const active = app.status === 'active'
  const closed = app.status === 'closed'
  const ordered = [...upcoming(app), ...app.activities.filter((a) => a.status !== 'pending')]
  const url = safeLink(app.url)
  return (
    <>
      <section className="om-section">
        <div className="om-inline">
          <Avatar name={app.company} />
          <div className="om-info">
            <h3>{app.company}</h3>
            {app.role || app.type}
          </div>
          <button
            className="om-button"
            disabled={busy}
            onClick={() => go({ kind: 'edit', base: app })}
          >
            <PencilLine size={15} />
            编辑
          </button>
        </div>
        <div className="om-badges">
          <span className="om-step">{app.stage}</span>
          {app.step && <span>{app.step}</span>}
          <span>
            {statuses[app.status]}
            {closed && app.result && ' · ' + app.result}
          </span>
        </div>
        {app.waiting && <p>下一步　{app.waiting}</p>}
        <div className="om-inline">
          <button
            className="om-link"
            disabled={busy}
            onClick={() =>
              apply(
                { ...app, status: active ? 'paused' : 'active', result: '' },
                active ? '暂停申请' : '恢复申请',
              )
            }
          >
            {active ? '暂停申请' : '恢复申请'}
          </button>
          {!closed && (
            <button
              className="om-link"
              disabled={busy}
              onClick={() => go({ kind: 'finish', base: app })}
            >
              结束申请
            </button>
          )}
          {url && (
            <a
              className="om-link"
              href={url.href}
              target="_blank"
              rel="noreferrer"
              title={url.href}
            >
              {url.hostname}
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      </section>
      <section className="om-section">
        <div className="om-inline">
          <strong className="om-info">日程与任务</strong>
          <button className="om-link" disabled={busy} onClick={() => editActivity(app)}>
            <CalendarPlus size={16} />
            添加日程
          </button>
        </div>
        {!ordered.length && <p>暂无日程，可添加面试、笔试或跟进提醒。</p>}
        {ordered.map((a) => (
          <button
            key={a.id}
            className="om-agenda"
            disabled={busy}
            onClick={() => editActivity(app, a)}
          >
            <span className="om-info">
              {a.title}
              <small>{activityText(a, user.timezone)}</small>
            </span>
            <small>{statusLabels[a.status]}</small>
            <ChevronRight size={15} />
          </button>
        ))}
      </section>
      <section className="om-section">
        <strong>申请信息</strong>
        <InfoList snapshot={app} />
      </section>
      <section className="om-section">
        <div className="om-inline">
          <History size={16} />
          <strong className="om-info">进度记录</strong>
          {timeline?.[1] && timeline[0].version === app.version && (
            <button
              className="om-link"
              disabled={busy}
              onClick={() => go({ kind: 'restore', base: app, entry: timeline[1] })}
            >
              撤销上次修改
            </button>
          )}
        </div>
        {!timeline && <p>{error || '正在获取历史…'}</p>}
        {timeline?.map((entry) => (
          <details key={entry.id} className="om-history">
            <summary>
              {entry.label}
              <small>
                v{entry.version} ·{' '}
                {DateTime.fromISO(entry.at).setZone(user.timezone).toFormat('yyyy/MM/dd HH:mm')}
              </small>
            </summary>
            <Summary snapshot={entry.snapshot} zone={user.timezone} />
            {entry.version < app.version && (
              <button
                className="om-link"
                disabled={busy}
                onClick={() => go({ kind: 'restore', base: app, entry })}
              >
                恢复此版本
              </button>
            )}
          </details>
        ))}
      </section>
      <button
        className="om-link danger om-delete"
        disabled={busy}
        onClick={() => go({ kind: 'delete', base: app })}
      >
        <Trash2 size={15} />
        永久删除
      </button>
    </>
  )
}

function InfoList({ snapshot: d }: { snapshot: Draft }) {
  const fields = ['type', 'plan', 'batch', 'city', 'channel', 'url', 'tags', 'notes'] as const
  return (
    <dl className="om-data">
      {fields.map(
        (k) =>
          d[k].length > 0 && (
            <div key={k}>
              <dt>{fieldLabels[k]}</dt>
              <dd>{k === 'tags' ? d.tags.join('、') : d[k]}</dd>
            </div>
          ),
      )}
      {Object.entries(d.extra).map(([k, v]) => (
        <div key={'extra-' + k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Summary({ snapshot: d, zone }: { snapshot: Draft; zone: string }) {
  return (
    <div className="om-snapshot">
      <strong>{[d.company, d.role].filter(Boolean).join(' · ')}</strong>
      <p>
        {[d.stage, d.step, statuses[d.status], d.result, d.waiting].filter(Boolean).join(' · ')}
      </p>
      <InfoList snapshot={d} />
      {d.activities.map((a) => (
        <p key={a.id}>
          {activityText(a, zone)} · {a.title} · {statusLabels[a.status]}
        </p>
      ))}
    </div>
  )
}

function Finish({
  app,
  zone,
  busy,
  submit,
  cancel,
}: {
  app: Application
  zone: string
  busy: boolean
  submit: (draft: Draft) => void
  cancel: () => void
}) {
  const [result, setResult] = useState('')
  const [cancelled, setCancelled] = useState(new Set<string>())
  const pending = upcoming(app)
  return (
    <form
      className="om-editor"
      onSubmit={(e) => {
        e.preventDefault()
        submit(closeDraft(app, result, cancelled))
      }}
    >
      <h3>
        {app.company} · {app.role || app.type}
      </h3>
      <label>
        申请结果
        <select required value={result} onChange={(e) => setResult(e.target.value)}>
          <option value="">选择结果</option>
          {results.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      {pending.length > 0 && (
        <div>
          <strong>勾选要取消的日程</strong>
          <p>未勾选的日程及提醒将继续保留。</p>
          {pending.map((a) => (
            <label key={a.id} className="om-cancel">
              <input
                type="checkbox"
                checked={cancelled.has(a.id)}
                onChange={(e) => {
                  const ids = new Set(cancelled)
                  if (e.target.checked) ids.add(a.id)
                  else ids.delete(a.id)
                  setCancelled(ids)
                }}
              />
              {activityText(a, zone)} · {a.title}
            </label>
          ))}
        </div>
      )}
      <div className="om-submit">
        <button type="button" className="om-button" onClick={cancel} disabled={busy}>
          取消
        </button>
        <button className="om-button primary" disabled={busy}>
          <Check size={15} />
          确认结束
        </button>
      </div>
    </form>
  )
}
