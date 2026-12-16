import { z } from 'zod'
import { draftSchema, timezone } from './validation.js'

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
