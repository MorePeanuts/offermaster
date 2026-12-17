import { DateTime, IANAZone } from 'luxon'
import { z } from 'zod'
import { stages, stepStatuses, type Step, types, type Activity, type Draft } from './model.js'

export const timezone = z
  .string()
  .max(100)
  .refine((tz) => IANAZone.isValidZone(tz), '无效时区')

const short = z.string().max(500)
const title = z.string().trim().min(1).max(200)
const link = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048)])

const id = z.uuid().toLowerCase()
export const stepSchema = z.object({
  id,
  name: z.string().trim().min(1).max(500),
  stage: z.enum(stages),
  status: z.enum(stepStatuses),
  primary: z.boolean(),
  recordedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  note: z.string().max(10000),
}) satisfies z.ZodType<Step>

export const activitySchema: z.ZodType<Activity> = z
  .object({
    id,
    stepId: id.optional(),
    title,
    kind: z.enum(['event', 'window', 'deadline', 'followup']),
    start: z.string().max(40),
    end: z.string().max(40).optional(),
    dateOnly: z.boolean(),
    timezone,
    reservedAt: z.iso.datetime().optional(),
    duration: z.int().min(1).max(10080).optional(),
    reminders: z.array(z.int().min(0).max(10080)).max(10),
    remindOnOpen: z.boolean().optional(),
    status: z.enum(['pending', 'done', 'cancelled']),
    note: z.string().max(10000),
    url: link,
  })
  .refine((item) => {
    const syntax = item.dateOnly ? z.iso.date() : z.iso.datetime()
    if (!syntax.safeParse(item.start).success) return false
    if (item.kind === 'window' && !item.end) return false
    if ((item.dateOnly || item.kind !== 'window') && item.duration !== undefined) return false
    if (item.kind !== 'window' && item.remindOnOpen !== undefined) return false
    if (item.kind !== 'window' && (item.kind !== 'event' || item.dateOnly) && item.end) return false
    if (item.reservedAt) {
      if (!item.duration || !item.end) return false
      const reserved = Date.parse(item.reservedAt)
      if (
        reserved < Date.parse(item.start) ||
        reserved + item.duration * 60000 > Date.parse(item.end)
      )
        return false
    }
    if (item.end === undefined) return true
    if (!syntax.safeParse(item.end).success) return false
    const elapsed = DateTime.fromISO(item.end).diff(DateTime.fromISO(item.start), 'minutes').minutes
    return (
      elapsed > 0 && (item.dateOnly || item.kind !== 'window' || elapsed >= (item.duration || 0))
    )
  }, '请检查日程的时间格式、开始和结束时间及作答时长')

export const draftSchema = z
  .object({
    company: title,
    role: short,
    type: z.enum(types),
    plan: short,
    stage: z.enum(stages),
    step: short,
    steps: z.array(stepSchema).max(200),
    status: z.enum(['active', 'paused', 'closed']),
    result: short,
    waiting: short,
    batch: short,
    city: short,
    channel: short,
    url: link,
    notes: z.string().max(20000),
    tags: z.array(short).max(100),
    extra: z.record(short, z.string().max(20000)).refine((x) => Object.keys(x).length <= 100),
    activities: z
      .array(activitySchema)
      .max(100)
      .refine(
        (items) => new Set(items.map((x) => x.id.toLowerCase())).size === items.length,
        '同一申请的日程 ID 不能重复',
      ),
  })
  .superRefine((draft, ctx) => {
    const ids = new Set(draft.steps.map((s) => s.id))
    const primary = draft.steps.filter((s) => s.primary)
    if (ids.size !== draft.steps.length || primary.length > 1)
      ctx.addIssue({
        code: 'custom',
        path: ['steps'],
        message: '环节 ID 不能重复，最多选择一个主环节',
      })
    if (primary.some((s) => s.stage !== draft.stage || s.name !== draft.step))
      ctx.addIssue({ code: 'custom', path: ['step'], message: '主环节与申请阶段或名称不一致' })
    if (draft.activities.some((a) => a.stepId && !ids.has(a.stepId)))
      ctx.addIssue({ code: 'custom', path: ['activities'], message: '关联环节不属于此申请' })
  }) satisfies z.ZodType<Draft>
