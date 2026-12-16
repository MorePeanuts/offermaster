import { z } from 'zod'
import { draftSchema } from '../shared/validation.js'
export { draftSchema, timezone } from '../shared/validation.js'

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
