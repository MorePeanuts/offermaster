import { useId, useState } from 'react'
import {
  emptyDraft,
  stages,
  types,
  type Application,
  type Draft,
  type JobType,
  type Stage,
} from '@offermaster/contracts'
import { ExtraFields, validateFields, type FieldPair } from './fields'
import { safeLink, stepOptions, waitingChoices } from './logic'

interface Props {
  apps: Application[]
  initial: Partial<Draft>
  creating: boolean
  busy: boolean
  submit: (draft: Draft) => void
  cancel: () => void
}

export function Editor({ apps, initial, creating, busy, submit, cancel }: Props) {
  const id = useId()
  const [d, setDraft] = useState<Draft>(() => ({ ...emptyDraft(), ...initial }))
  const [fields, setFields] = useState<FieldPair[]>(() => Object.entries(d.extra))
  const [tags, setTags] = useState(d.tags.join('，'))
  const [error, setError] = useState('')
  const project = d.type === '项目申请'
  const plans = [...new Set(apps.map((a) => a.plan).filter(Boolean))]
  const steps = stepOptions(apps, d)

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft({ ...d, [key]: value })
  }

  function save() {
    if (!d.company.trim()) return setError('请填写公司、机构或申请名称')
    if (d.url.trim() && !safeLink(d.url.trim()))
      return setError('投递链接需要以 https:// 或 http:// 开头，且不能包含账号和密码')
    const invalid = validateFields(fields)
    if (invalid) return setError(invalid)
    setError('')
    submit({
      ...d,
      company: d.company.trim(),
      role: d.role.trim(),
      step: d.step.trim(),
      plan: d.plan.trim(),
      url: d.url.trim(),
      waiting: d.waiting.trim(),
      tags:
        tags === d.tags.join('，')
          ? d.tags
          : [
              ...new Set(
                tags
                  .split(/[,，]/)
                  .map((t) => t.trim())
                  .filter(Boolean),
              ),
            ],
      extra: Object.fromEntries(fields.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v])),
    })
  }
  return (
    <form
      className="om-editor"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="om-form-grid">
        <label>
          {project ? '机构 / 申请名称' : '公司 / 申请名称'} *
          <input
            autoFocus
            required
            maxLength={200}
            placeholder="只填名称即可保存"
            value={d.company}
            onChange={(e) => set('company', e.target.value)}
          />
        </label>
        <label>
          {project ? '项目' : '岗位'}
          <input
            maxLength={500}
            placeholder={project ? '例如 访问研究项目' : '例如 后端工程师'}
            value={d.role}
            onChange={(e) => set('role', e.target.value)}
          />
        </label>
        <label>
          类型
          <select value={d.type} onChange={(e) => set('type', e.target.value as JobType)}>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          求职计划
          <input
            list={id + 'plans'}
            maxLength={500}
            placeholder="选择或输入新计划"
            value={d.plan}
            onChange={(e) => set('plan', e.target.value)}
          />
          <datalist id={id + 'plans'}>
            {plans.map((p) => (
              <option value={p} key={p} />
            ))}
          </datalist>
        </label>
        <label>
          当前阶段
          <select
            value={d.stage}
            onChange={(e) => setDraft({ ...d, stage: e.target.value as Stage, step: '' })}
          >
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          具体环节
          <input
            list={id + 'steps'}
            maxLength={500}
            placeholder="选择或自定义环节"
            value={d.step}
            onChange={(e) => set('step', e.target.value)}
          />
          <datalist id={id + 'steps'}>
            {steps.map((s) => (
              <option value={s} key={s} />
            ))}
          </datalist>
        </label>
        {steps.length > 0 && (
          <div className="om-wide om-chips">
            {steps.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={d.step === s}
                onClick={() => set('step', d.step === s ? '' : s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <label className="om-wide">
          下一步
          <input
            maxLength={500}
            list={id + 'waiting'}
            placeholder="例如 等待反馈"
            value={d.waiting}
            onChange={(e) => set('waiting', e.target.value)}
          />
          <datalist id={id + 'waiting'}>
            {waitingChoices.map((w) => (
              <option value={w} key={w} />
            ))}
          </datalist>
        </label>
      </div>
      <details className="om-more" open={!creating || undefined}>
        <summary>更多信息</summary>
        <div className="om-form-grid">
          <label>
            批次
            <input maxLength={500} value={d.batch} onChange={(e) => set('batch', e.target.value)} />
          </label>
          <label>
            地点
            <input maxLength={500} value={d.city} onChange={(e) => set('city', e.target.value)} />
          </label>
          <label>
            渠道
            <input
              maxLength={500}
              value={d.channel}
              onChange={(e) => set('channel', e.target.value)}
            />
          </label>
          <label>
            标签
            <input
              placeholder="用逗号分隔"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </label>
          <label className="om-wide">
            投递链接
            <input
              maxLength={2048}
              placeholder="https://"
              value={d.url}
              onChange={(e) => set('url', e.target.value)}
            />
          </label>
        </div>
        <ExtraFields type={d.type} fields={fields} change={setFields} />
      </details>
      <label>
        备注
        <textarea
          rows={3}
          maxLength={20000}
          value={d.notes}
          placeholder="记录电话沟通、岗位要求或面试复盘"
          onChange={(e) => set('notes', e.target.value)}
        />
      </label>
      <div className="om-submit">
        {error && <div role="alert">{error}</div>}
        <button type="button" className="om-button" disabled={busy} onClick={cancel}>
          取消
        </button>
        <button type="submit" className="om-button primary" disabled={busy}>
          {busy ? '保存中…' : creating ? '保存申请' : '保存修改'}
        </button>
      </div>
    </form>
  )
}
