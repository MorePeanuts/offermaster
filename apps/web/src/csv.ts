import Papa from 'papaparse'
import { DateTime } from 'luxon'
import { emptyDraft, stages, type Draft, type Stage } from '@offermaster/contracts'
import { draftSchema } from '@offermaster/contracts'
import { statuses, fieldLabels } from './applications/logic'

export const labels = {
  ...fieldLabels,
  interview: '面试时间',
  exam: '笔试时间',
  due: '截止时间',
  followup: '跟进日期',
  custom: '保留为自定义字段',
  ignore: '忽略',
}
export type Column = keyof typeof labels
const aliases: Record<string, Column> = {
  公司名称: 'company',
  机构: 'company',
  企业: 'company',
  岗位: 'role',
  项目: 'role',
  职位名称: 'role',
  职位链接: 'url',
  投递渠道: 'channel',
  城市: 'city',
  求职类型: 'type',
  申请类型: 'type',
  进度: 'stage',
  当前阶段: 'stage',
  轮次: 'step',
  面试日期: 'interview',
  申请状态: 'status',
  company: 'company',
  role: 'role',
  stage: 'stage',
  notes: 'notes',
}
const stageNames: Record<string, Stage> = {
  待投递: '意向',
  已投递: '已提交',
  网申: '已提交',
  简历筛选: '已提交',
  笔试: '测评 / 材料',
  测评: '测评 / 材料',
  面试: '面试 / 沟通',
  一面: '面试 / 沟通',
  二面: '面试 / 沟通',
  三面: '面试 / 沟通',
  终面: '面试 / 沟通',
  offer: '录用 / 决策',
  录用: '录用 / 决策',
}

function lookup<T>(obj: Record<string, T>, key: string) {
  return Object.hasOwn(obj, key) ? obj[key] : undefined
}

export function parseSheet(text: string) {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', '\t', ';'],
    preview: 502,
  })
  const problem = result.errors.find((e) => e.code !== 'UndetectableDelimiter')
  if (problem) throw new Error('无法读取表格，请检查引号和分隔符')
  const [headers, ...rows] = result.data
  if (!headers?.length || !rows.length) throw new Error('请包含表头和至少一行申请')
  if (rows.length > 500 || headers.length > 100)
    throw new Error('一次最多导入 500 行、100 列，请拆分后重试')
  const names = headers.map((value, index) => value.trim() || '列 ' + (index + 1))
  const mapping = names.map(
    (name) =>
      lookup(aliases, name.toLowerCase()) ??
      (Object.keys(labels) as Column[]).find((key) => labels[key] === name) ??
      'custom',
  )
  return { names, rows, mapping }
}

export function parseStage(raw: string) {
  return (
    stages.find((x) => x.replaceAll(' ', '') === raw.replaceAll(' ', '')) ??
    lookup(stageNames, raw.toLowerCase())
  )
}
const timeFields = ['interview', 'exam', 'due', 'followup'] as const
export function convert(
  row: string[],
  names: string[],
  columns: Column[],
  timezone: string,
  stageMap: Record<string, Stage>,
) {
  if (row.length > names.length) throw new Error('列数多于表头')
  const fields: Record<string, string> = Object.create(null)
  const extra: Record<string, string> = Object.create(null)
  columns.forEach((key, i) => {
    const value = row[i] ?? ''
    if (!value.trim() || key === 'ignore') return
    if (key === 'custom') {
      if (Object.hasOwn(extra, names[i]) || names[i] === '__proto__')
        throw new Error('请检查自定义列名称')
      extra[names[i]] = value
    } else fields[key] = value
  })
  const obj: Record<string, unknown> = { ...emptyDraft(), ...fields }
  if (!fields.company?.trim()) throw new Error('缺少公司或申请名称')
  if (fields.stage) {
    const raw = fields.stage.trim()
    const stage = lookup(stageMap, raw) ?? parseStage(raw)
    if (!stage) throw new Error('需要映射阶段：' + raw)
    obj.stage = stage
    if (!fields.step && !stages.includes(raw as Stage)) obj.step = raw
  }
  if (fields.status)
    obj.status =
      (Object.keys(statuses) as (keyof typeof statuses)[]).find(
        (key) => statuses[key] === fields.status,
      ) ?? fields.status
  if (fields.tags)
    obj.tags = fields.tags.startsWith('[')
      ? parseCollection(fields.tags, true)
      : fields.tags
          .split(/[,，;；、]/)
          .map((t) => t.trim())
          .filter(Boolean)
  obj.extra = { ...(fields.extra ? parseCollection(fields.extra, false) : {}), ...extra }
  const activities = fields.activities ? parseCollection(fields.activities, true) : []
  for (const key of timeFields) {
    if (!fields[key]) continue
    const parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(
      fields[key].trim(),
    )
    if (!parts) throw new Error(labels[key] + '格式无效，请填写年月日和可选的时分')
    const [, year, month, day, hour, minute] = parts
    const raw =
      year +
      '-' +
      month.padStart(2, '0') +
      '-' +
      day.padStart(2, '0') +
      (hour ? 'T' + hour.padStart(2, '0') + ':' + minute : '')
    const time = DateTime.fromISO(raw, { zone: timezone })
    const dateOnly = raw.length === 10
    if (
      !time.isValid ||
      time.toFormat(dateOnly ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm") !== raw ||
      time.getPossibleOffsets().length > 1
    )
      throw new Error(labels[key] + '格式无效或当地时间有歧义')
    activities.push({
      id: crypto.randomUUID(),
      title: labels[key].slice(0, 2),
      kind: key === 'due' ? 'deadline' : key === 'followup' ? 'followup' : 'event',
      dateOnly,
      timezone,
      start: dateOnly ? raw : time.toUTC().toISO(),
      reminders: key === 'followup' ? [0] : [1440, 60],
      status: 'pending',
      note: '',
      url: '',
    })
  }
  obj.activities = activities
  if (fields.steps) obj.steps = parseCollection(fields.steps, true)
  const result = draftSchema.safeParse(obj)
  if (!result.success) {
    const field = result.error.issues[0].path[0] as Column
    throw new Error(labels[field] + '格式或长度有误')
  }
  return result.data
}

function parseCollection(value: string, array: true): unknown[]
function parseCollection(value: string, array: false): Record<string, string>
function parseCollection(value: string, array: boolean) {
  try {
    const data: unknown = JSON.parse(value)
    if (array && Array.isArray(data)) return data
    if (!array && data && typeof data === 'object' && !Array.isArray(data))
      return data as Record<string, string>
  } catch {
    /* reported beside the source row */
  }
  throw new Error('标签、补充信息、环节记录或日程的 JSON 格式有误')
}

export function fingerprint(d: Draft) {
  return JSON.stringify(
    [d.company, d.role, d.plan, d.batch, d.type, d.city].map((x) => x.trim().toLowerCase()),
  )
}

export function writeCsv(items: Draft[]) {
  const keys = Object.keys(emptyDraft()) as (keyof Draft)[]
  return (
    '\uFEFF' +
    Papa.unparse(
      [
        keys.map((k) => fieldLabels[k]),
        ...items.map((item) =>
          keys.map((k) => (typeof item[k] === 'string' ? item[k] : JSON.stringify(item[k]))),
        ),
      ],
      { escapeFormulae: /^(?:\s*[=+@\-＝＋＠－]|[\t\r\n])/u },
    )
  )
}
