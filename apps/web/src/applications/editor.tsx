import { useStepSchedules } from './step-schedules'
import { withNamedStep, primaryStep, changeFocus, nextAction } from '@offermaster/domain'
import { Alert, Button, Collapse, Input, Select } from 'antd'
import { options, Suggestions } from '../controls'
import { useState } from 'react'
import {
  emptyDraft,
  stages,
  types,
  type Application,
  type Draft,
  type JobType,
  type Profile,
  type Stage,
} from '@offermaster/contracts'
import { ExtraFields, validateFields, type FieldPair } from './fields'
import {
  similarApplications,
  identifyingDetails,
  safeLink,
  stepOptions,
  waitingChoices,
} from './logic'

interface Props {
  user: Profile
  base?: Application
  apps: Application[]
  initial: Partial<Draft>
  creating: boolean
  busy: boolean
  submit: (draft: Draft) => void
  openApp: (app: Application) => void
  cancel: () => void
}

export function Editor({
  apps,
  user,
  base,
  initial,
  creating,
  busy,
  submit,
  cancel,
  openApp,
}: Props) {
  const [d, setDraft] = useState<Draft>(() => ({ ...emptyDraft(), ...initial }))
  const [fields, setFields] = useState<FieldPair[]>(() => Object.entries(d.extra))
  const [tags, setTags] = useState(d.tags.join('，'))
  const [error, setError] = useState('')
  const similar = creating ? similarApplications(apps, d) : []
  const project = d.type === '项目申请'
  const plans = [...new Set(apps.map((a) => a.plan).filter(Boolean))]
  const steps = stepOptions(apps, d)
  const [newId] = useState(() => crypto.randomUUID())
  const schedules = useStepSchedules({
    apps,
    user,
    app: base,
    step: base && primaryStep(base),
    name: d.step,
    stage: d.stage,
  })

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft({ ...d, [key]: value })
  }

  function save(element: HTMLFormElement) {
    if (!d.company.trim()) return setError('请填写公司、机构或申请名称')
    if (d.url.trim() && !safeLink(d.url.trim()))
      return setError('投递链接需要以 https:// 或 http:// 开头，且不能包含账号和密码')
    const invalid = validateFields(fields)
    if (invalid) return setError(invalid)
    setError('')
    const draft = withNamedStep(changeFocus(d, d.stage, d.step), new Date().toISOString(), newId)
    const activities = schedules.collect(element, primaryStep(draft)?.id)
    if (!activities) return
    submit({
      ...draft,
      activities,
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
        save(e.currentTarget)
      }}
    >
      <div className="om-form-grid">
        <label>
          {project ? '机构 / 申请名称' : '公司 / 申请名称'} *
          <Input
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
          <Input
            maxLength={500}
            placeholder={project ? '例如 访问研究项目' : '例如 后端工程师'}
            value={d.role}
            onChange={(e) => set('role', e.target.value)}
          />
        </label>
        <label>
          类型
          <Select<JobType>
            aria-label="类型"
            value={d.type}
            onChange={(type) => set('type', type)}
            options={options(types)}
          />
        </label>
        <label>
          求职计划
          <Suggestions
            label="求职计划"
            value={d.plan}
            placeholder="选择或输入新计划"
            choices={plans}
            onChange={(v) => set('plan', v)}
          />
        </label>
        <label>
          当前阶段
          <Select<Stage>
            aria-label="当前阶段"
            value={d.stage}
            onChange={(stage) => setDraft({ ...d, stage, step: '' })}
            options={options(stages)}
          />
        </label>
        <label>
          具体环节
          <Suggestions
            label="具体环节"
            value={d.step}
            placeholder="选择或自定义环节"
            choices={steps}
            onChange={(v) => set('step', v)}
          />
        </label>
        {!creating && (initial.step !== d.step || initial.stage !== d.stage) && (
          <small className="om-wide">
            更换环节会保留原记录。修改原环节名称请在申请详情中选择「修改」。
          </small>
        )}
        {steps.length > 0 && (
          <div className="om-wide om-chips">
            {steps.map((s) => (
              <Button
                key={s}
                htmlType="button"
                size="small"
                color={d.step === s ? 'primary' : 'default'}
                variant="filled"
                aria-pressed={d.step === s}
                onClick={() => set('step', d.step === s ? '' : s)}
              >
                {s}
              </Button>
            ))}
          </div>
        )}
      </div>
      {similar.length > 0 && (
        <Alert
          type="warning"
          showIcon
          title="已有相似申请，是否为另一次投递？"
          description={
            <div className="sc-field">
              {similar.map((a) => (
                <div key={a.id}>
                  <Button type="link" disabled={busy} onClick={() => openApp(a)}>
                    查看已有申请
                  </Button>
                  {a.plan} · {a.stage} · {identifyingDetails(a, user.timezone)}
                </div>
              ))}
            </div>
          }
        />
      )}
      {schedules.fields}
      <Collapse
        className="om-more"
        ghost
        size="small"
        defaultActiveKey={creating ? [] : ['details']}
        items={[
          {
            key: 'details',
            label: '更多信息',
            children: (
              <>
                <div className="om-form-grid">
                  <label className="om-wide">
                    下一步（留空时自动推导）
                    <Suggestions
                      label="下一步"
                      value={d.waiting}
                      placeholder={
                        nextAction(
                          { ...changeFocus(d, d.stage, d.step), waiting: '' },
                          Date.now(),
                        ) || '例如 等待反馈'
                      }
                      choices={waitingChoices}
                      onChange={(v) => set('waiting', v)}
                    />
                  </label>
                  <label className="om-wide">
                    备注
                    <Input.TextArea
                      rows={3}
                      maxLength={20000}
                      value={d.notes}
                      placeholder="记录电话沟通、岗位要求或面试复盘"
                      onChange={(e) => set('notes', e.target.value)}
                    />
                  </label>
                  <label>
                    批次
                    <Input
                      maxLength={500}
                      value={d.batch}
                      onChange={(e) => set('batch', e.target.value)}
                    />
                  </label>
                  <label>
                    地点
                    <Input
                      maxLength={500}
                      value={d.city}
                      onChange={(e) => set('city', e.target.value)}
                    />
                  </label>
                  <label>
                    渠道
                    <Input
                      maxLength={500}
                      value={d.channel}
                      onChange={(e) => set('channel', e.target.value)}
                    />
                  </label>
                  <label>
                    标签
                    <Input
                      placeholder="用逗号分隔"
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                    />
                  </label>
                  <label className="om-wide">
                    投递链接
                    <Input
                      maxLength={2048}
                      placeholder="https://"
                      value={d.url}
                      onChange={(e) => set('url', e.target.value)}
                    />
                  </label>
                </div>
                <ExtraFields type={d.type} fields={fields} change={setFields} />
              </>
            ),
          },
        ]}
      />
      <div className="om-submit">
        {schedules.error}
        {error && <Alert type="error" showIcon title={error} />}
        <Button htmlType="button" disabled={busy} onClick={cancel}>
          取消
        </Button>
        <Button htmlType="submit" type="primary" disabled={busy}>
          {busy ? '保存中…' : similar.length ? '另投一次' : creating ? '保存申请' : '保存修改'}
        </Button>
      </div>
    </form>
  )
}
