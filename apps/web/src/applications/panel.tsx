import { DeleteStep, StepEditor, StepTimeline } from './steps'
import { ProgressDialog } from './progress'
import { nextAction, stepLabels } from '@offermaster/domain'
import {
  Alert,
  Button,
  Checkbox,
  Collapse,
  Descriptions,
  Empty,
  Modal,
  Select,
  Spin,
  Tag,
} from 'antd'
import { options } from '../controls'
import { useHistory } from '../queries'
import { useState } from 'react'
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  ChevronRight,
  ExternalLink,
  History,
  PencilLine,
  Trash2,
} from 'lucide-react'
import { DateTime } from 'luxon'
import type { Activity, Step, Application, Draft, HistoryItem } from '@offermaster/contracts'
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
  | { kind: 'removeStep'; base: Application; step: Step }
  | { kind: 'step'; base: Application; step?: Step }
  | { kind: 'edit'; base?: Application }
  | { kind: 'finish' | 'delete'; base: Application }
  | { kind: 'restore'; base: Application; entry: HistoryItem }

const titles = {
  view: '申请详情',
  step: '管理环节',
  removeStep: '删除环节',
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
  const base = mode.kind === 'view' ? app : mode.base
  const title = app ? titles[mode.kind] : '新增申请'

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

  return (
    <Modal
      open
      centered
      width={620}
      footer={null}
      className="om-apps om-panel"
      title={
        <div className="om-inline">
          {app && mode.kind !== 'view' && (
            <Button
              type="text"
              size="small"
              className="om-icon"
              aria-label="返回详情"
              disabled={busy}
              onClick={back}
              icon={<ArrowLeft size={18} />}
            />
          )}
          {title}
        </div>
      }
      aria-label={title}
      closable={{ disabled: busy, 'aria-label': '关闭' }}
      mask={{ closable: mode.kind === 'view' && !busy }}
      keyboard={!busy}
      onCancel={(event) => {
        if (busy) return
        if ('key' in event) back()
        else onDismiss()
      }}
    >
      <div className="om-panel-scroll" key={mode.kind}>
        {error && <Alert showIcon type="error" className="om-error" title={error} />}
        {mode.kind === 'edit' && (
          <Editor
            user={user}
            base={mode.base}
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
        {mode.kind === 'removeStep' && (
          <DeleteStep
            app={mode.base}
            step={mode.step}
            zone={user.timezone}
            submit={apply}
            cancel={back}
            busy={busy}
          />
        )}
        {mode.kind === 'step' && (
          <StepEditor
            user={user}
            app={mode.base}
            step={mode.step}
            apps={apps}
            submit={apply}
            cancel={back}
            busy={busy}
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
              <Button disabled={busy} onClick={back}>
                取消
              </Button>
              <Button
                type="primary"
                disabled={busy}
                onClick={() => void apply(mode.entry.snapshot, '恢复至版本 ' + mode.entry.version)}
              >
                确认恢复
              </Button>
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
              <Button disabled={busy} onClick={back}>
                取消
              </Button>
              <Button danger disabled={busy} onClick={() => void deleteApp(mode.base)}>
                确认永久删除
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

function Details({
  app,
  notify,
  user,
  editActivity,
  go,
  apply,
  busy,
}: Props & {
  app: Application
  go: (mode: Mode) => void
  apply: (d: Draft, label: string) => void
  busy: boolean
}) {
  const { data: timeline, error } = useHistory(app)

  const [progress, setProgress] = useState<{ app: Application; item?: Activity }>()
  const next = nextAction(app, Date.now())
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
          <Button disabled={busy} onClick={() => go({ kind: 'edit', base: app })}>
            <PencilLine size={15} />
            编辑
          </Button>
        </div>
        <div className="om-badges">
          <Tag variant="filled" color="cyan">
            {app.stage}
          </Tag>
          {app.step && <Tag variant="filled">{app.step}</Tag>}
          <Tag variant="filled">
            {statuses[app.status]}
            {closed && app.result && ' · ' + app.result}
          </Tag>
        </div>
        {next && (
          <div className="om-inline">
            <span className="om-info">
              下一步　{next} <small>{app.waiting ? '手动' : '自动'}</small>
            </span>
            {app.waiting && (
              <Button
                type="link"
                disabled={busy}
                onClick={() => apply({ ...app, waiting: '' }, '恢复自动推导下一步')}
              >
                恢复自动
              </Button>
            )}
            <Button type="primary" disabled={busy} onClick={() => setProgress({ app })}>
              推进申请
            </Button>
          </div>
        )}
        <div className="om-inline">
          <Button
            type="link"
            disabled={busy}
            onClick={() =>
              apply(
                { ...app, status: active ? 'paused' : 'active', result: '' },
                active ? '暂停申请' : '恢复申请',
              )
            }
          >
            {active ? '暂停申请' : '恢复申请'}
          </Button>
          {!closed && (
            <Button type="link" disabled={busy} onClick={() => go({ kind: 'finish', base: app })}>
              结束申请
            </Button>
          )}
          {url && (
            <Button type="link" href={url.href} target="_blank" rel="noreferrer" title={url.href}>
              {url.hostname}
              <ExternalLink size={14} />
            </Button>
          )}
        </div>
      </section>
      <section className="om-section">
        <div className="om-inline">
          <strong className="om-info">日程与任务</strong>
          <Button type="link" disabled={busy} onClick={() => editActivity(app)}>
            <CalendarPlus size={16} />
            添加日程
          </Button>
        </div>
        {!ordered.length && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无日程，可添加面试、笔试或跟进提醒。"
          />
        )}
        {ordered.map((a) => (
          <div className="om-inline" key={a.id}>
            <Button
              type="text"
              className="om-agenda om-info"
              disabled={busy}
              onClick={() => editActivity(app, a)}
            >
              <span className="om-info">
                {a.title}
                <small>
                  {activityText(a, user.timezone)}
                  {a.stepId && ' · ' + app.steps.find((s) => s.id === a.stepId)?.name}
                </small>
              </span>
              <small>{statusLabels[a.status]}</small>
              <ChevronRight size={15} />
            </Button>
            {a.status === 'pending' && (
              <Button type="link" disabled={busy} onClick={() => setProgress({ app, item: a })}>
                完成
              </Button>
            )}
          </div>
        ))}
      </section>
      <StepTimeline
        app={app}
        zone={user.timezone}
        edit={(step) => go({ kind: 'step', base: app, step })}
        remove={(step) => go({ kind: 'removeStep', base: app, step })}
      />
      {progress && (
        <ProgressDialog
          {...progress}
          zone={user.timezone}
          notify={notify}
          close={() => setProgress(undefined)}
        />
      )}
      <section className="om-section">
        <strong>申请信息</strong>
        <InfoList snapshot={app} />
      </section>
      <section className="om-section">
        <div className="om-inline">
          <History size={16} />
          <strong className="om-info">进度记录</strong>
          {timeline?.[1] && timeline[0].version === app.version && (
            <Button
              type="link"
              disabled={busy}
              onClick={() => go({ kind: 'restore', base: app, entry: timeline[1] })}
            >
              撤销上次修改
            </Button>
          )}
        </div>
        {error ? (
          <Alert type="error" title={error.message} />
        ) : !timeline ? (
          <Spin aria-label="正在获取历史" />
        ) : (
          <Collapse
            ghost
            size="small"
            className="om-history"
            items={timeline.map((entry) => ({
              key: entry.id,
              label: (
                <>
                  {entry.label}
                  <small>
                    v{entry.version} ·{' '}
                    {DateTime.fromISO(entry.at).setZone(user.timezone).toFormat('yyyy/MM/dd HH:mm')}
                  </small>
                </>
              ),
              children: (
                <>
                  <Summary snapshot={entry.snapshot} zone={user.timezone} />
                  {entry.version < app.version && (
                    <Button
                      type="link"
                      disabled={busy}
                      onClick={() => go({ kind: 'restore', base: app, entry })}
                    >
                      恢复此版本
                    </Button>
                  )}
                </>
              ),
            }))}
          />
        )}
      </section>
      <Button
        type="link"
        danger
        className="om-delete"
        disabled={busy}
        onClick={() => go({ kind: 'delete', base: app })}
      >
        <Trash2 size={15} />
        永久删除
      </Button>
    </>
  )
}

function InfoList({ snapshot: d }: { snapshot: Draft }) {
  const fields = ['type', 'plan', 'batch', 'city', 'channel', 'url', 'tags', 'notes'] as const
  return (
    <Descriptions
      size="small"
      column={1}
      colon={false}
      className="om-data"
      items={[
        ...fields
          .filter((k) => d[k].length > 0)
          .map((k) => ({
            key: k,
            label: fieldLabels[k],
            children: k === 'tags' ? d.tags.join('、') : d[k],
          })),
        ...Object.entries(d.extra).map(([k, v]) => ({ key: 'extra-' + k, label: k, children: v })),
      ]}
    />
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
      {d.steps.map((s) => (
        <p key={s.id}>
          {s.name} · {stepLabels[s.status]}
          {s.primary ? ' · 主环节' : ''}
          {s.note && ' · ' + s.note}
        </p>
      ))}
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
        <Select
          aria-label="申请结果"
          value={result || undefined}
          placeholder="选择结果"
          options={options(results)}
          onChange={setResult}
        />
      </label>
      {pending.length > 0 && (
        <div>
          <strong>勾选要取消的日程</strong>
          <p>未勾选的日程及提醒将继续保留。</p>
          {pending.map((a) => (
            <Checkbox
              key={a.id}
              className="om-cancel"
              checked={cancelled.has(a.id)}
              onChange={(e) => {
                const ids = new Set(cancelled)
                if (e.target.checked) ids.add(a.id)
                else ids.delete(a.id)
                setCancelled(ids)
              }}
            >
              {activityText(a, zone)} · {a.title}
            </Checkbox>
          ))}
        </div>
      )}
      <div className="om-submit">
        <Button htmlType="button" onClick={cancel} disabled={busy}>
          取消
        </Button>
        <Button htmlType="submit" type="primary" disabled={busy || !result}>
          <Check size={15} />
          确认结束
        </Button>
      </div>
    </form>
  )
}
