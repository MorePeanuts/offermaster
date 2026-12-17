import { z } from 'zod'
import { activitySchema, draftSchema, timezone } from './validation.js'

// One confirmed decision can complete an activity, advance a step and schedule a reminder.
const id = z.uuid().toLowerCase()
export const progressSchema = z.object({
  version: z.int().positive(),
  activityId: id.optional(),
  editedActivity: activitySchema.optional(),
  cancelFollowUps: z.array(id).max(100).optional(),
  stepId: id.optional(),
  resetWaiting: z.boolean().optional(),
  decision: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('only') }),
    z.object({
      kind: z.literal('wait'),
      newId: id.optional(),
      followUp: activitySchema.optional(),
    }),
    z.object({ kind: z.literal('task'), task: activitySchema }),
    z.object({
      kind: z.literal('interview'),
      id,
      name: z.string().trim().min(1).max(200),
      appointment: activitySchema.optional(),
    }),
    z.object({ kind: z.literal('offer'), id }),
    z.object({
      kind: z.literal('close'),
      result: z.enum(['未通过', '主动退出']),
      cancel: z.array(id).max(100),
    }),
  ]),
})
export type Progress = z.infer<typeof progressSchema>

const title = z.string().trim().min(1).max(200)
export const editSchema = z.object({
  version: z.int().min(1).max(2147483647),
  draft: draftSchema,
  label: title,
})

export const batchSchema = z.object({
  items: z
    .array(editSchema.extend({ id: z.uuid() }))
    .min(1)
    .max(500),
})

export const importSchema = z.object({ items: z.array(draftSchema).min(1).max(500) })

export const credentialsSchema = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8).max(128),
})
export const verifySchema = z.object({ code: z.string().regex(/^\d{6}$/) })
export const settingsSchema = z.object({ timezone, emailEnabled: z.boolean() })
export const readSchema = z.object({ id: z.uuid().optional() })
export const deleteSchema = editSchema.pick({ version: true })
export const undoImportSchema = z.object({ importId: z.uuid() })
