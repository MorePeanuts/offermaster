import {
  stages,
  type Activity,
  type Application,
  type Draft,
  type JobType,
  type Stage,
} from '@offermaster/contracts'
import { targetMs } from './time.js'

// Every step belongs to a main stage, but it never dictates the next stage.
const templates: Record<JobType, string[][]> = {
  校招: [
    ['收藏', '准备简历'],
    ['网申', '简历筛选'],
    ['笔试', '性格测评'],
    ['群面', '技术一面', '技术二面', 'HR 面'],
    ['谈薪', '签约'],
  ],
  社招: [
    ['猎头沟通'],
    ['内推', '简历筛选'],
    ['在线测评'],
    ['电话沟通', '技术面', '终面'],
    ['谈薪', '背调', '入职准备'],
  ],
  实习: [
    ['准备投递'],
    ['已投递'],
    ['作业', '笔试'],
    ['业务面', '交叉面'],
    ['确认入职', '转正沟通'],
  ],
  项目申请: [['选项目'], ['提交申请'], ['补件', '推荐信'], ['答辩', '面谈'], ['录取决定']],
  自定义: [[], [], [], [], []],
}

export function stepOptions(apps: Application[], draft: Draft) {
  const previous = apps.filter(
    (a) => a.stage === draft.stage && a.type === draft.type && a.plan === draft.plan,
  )
  return [
    ...new Set([
      ...templates[draft.type][stages.indexOf(draft.stage)],
      ...previous.map((a) => a.step).filter(Boolean),
    ]),
  ]
}

export function move(app: Application, stage: Stage): Application {
  return app.stage === stage
    ? app
    : {
        ...app,
        stage,
        step: '',
        steps: app.steps.map((s) => (s.primary ? { ...s, primary: false } : s)),
      }
}

export function followUp(app: Application, day: string, timezone: string): Application {
  const entry: Activity = {
    id: crypto.randomUUID(),
    stepId: app.steps.find((s) => s.primary)?.id,
    title: '跟进申请进展',
    kind: 'followup',
    start: day,
    dateOnly: true,
    timezone,
    reminders: [0],
    status: 'pending',
    note: '',
    url: '',
  }
  return { ...app, activities: [...app.activities, entry] }
}

export function closeDraft(draft: Draft, result: string, cancel: Set<string>): Draft {
  return {
    ...draft,
    status: 'closed',
    result,
    activities: draft.activities.map((a) =>
      a.status === 'pending' && cancel.has(a.id) ? { ...a, status: 'cancelled' } : a,
    ),
  }
}

export function upcoming(app: Draft) {
  return app.activities
    .filter((a) => a.status === 'pending')
    .sort((a, b) => targetMs(a) - targetMs(b))
}
