import { DateTime, IANAZone } from 'luxon'
import { z } from 'zod'
import { stages, types, type Activity, type Draft } from './model.js'

export const timezone = z
  .string()
  .max(100)
  .refine((tz) => IANAZone.isValidZone(tz), '无效时区')

const short = z.string().max(500)
const title = z.string().trim().min(1).max(200)
const link = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048)])

export const activitySchema: z.ZodType<Activity> = z
  .object({
    id: z.uuid().toLowerCase(),
    title,
    kind: z.enum(['event', 'window', 'deadline', 'followup']),
    start: z.string().max(40),
    end: z.string().max(40).optional(),
    dateOnly: z.boolean(),
    timezone,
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
    if (item.end === undefined) return true
    if (!syntax.safeParse(item.end).success) return false
    const elapsed = DateTime.fromISO(item.end).diff(DateTime.fromISO(item.start), 'minutes').minutes
    return (
      elapsed > 0 && (item.dateOnly || item.kind !== 'window' || elapsed >= (item.duration || 0))
    )
  }, '请检查日程的时间格式、开始和结束时间及作答时长')

export const draftSchema = z.object({
  company: title,
  role: short,
  type: z.enum(types),
  plan: short,
  stage: z.enum(stages),
  step: short,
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
}) satisfies z.ZodType<Draft>
