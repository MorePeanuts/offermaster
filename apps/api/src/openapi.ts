import {
  createParamDecorator,
  type ExecutionContext,
  type INestApplication,
  type PipeTransform,
} from '@nestjs/common'
import {
  ApiBody,
  ApiOkResponse,
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger'
import type { Request } from 'express'
import { z } from 'zod'
import {
  activitySchema,
  stepSchema,
  progressSchema,
  batchSchema,
  credentialsSchema,
  deleteSchema,
  draftSchema,
  editSchema,
  importSchema,
  readSchema,
  settingsSchema,
  undoImportSchema,
  verifySchema,
  type Application,
  type HistoryItem,
  type Workspace,
  type Profile,
  type Notice,
} from '@offermaster/contracts'

const inputs = {
  Empty: z.object({}),
  Credentials: credentialsSchema,
  Verify: verifySchema,
  Settings: settingsSchema,
  Draft: draftSchema,
  Edit: editSchema,
  Progress: progressSchema,
  Batch: batchSchema,
  Delete: deleteSchema,
  Import: importSchema,
  UndoImport: undoImportSchema,
  Read: readSchema,
}

const application = draftSchema.safeExtend({
  id: z.uuid(),
  version: z.int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  importId: z.uuid().optional(),
}) satisfies z.ZodType<Application>
const history = z.object({
  id: z.uuid(),
  version: z.int().positive(),
  at: z.iso.datetime(),
  label: z.string(),
  snapshot: draftSchema,
}) satisfies z.ZodType<HistoryItem>
const profile = z.object({
  email: z.email(),
  timezone: z.string(),
  verified: z.boolean(),
  emailEnabled: z.boolean(),
}) satisfies z.ZodType<Profile>
const notice = z.object({
  id: z.uuid(),
  appId: z.uuid(),
  title: z.string(),
  at: z.iso.datetime(),
  read: z.boolean(),
}) satisfies z.ZodType<Notice>
const workspace = z.object({
  user: profile,
  apps: z.array(application),
  notices: z.array(notice),
  mailMode: z.enum(['preview', 'external', 'off']),
}) satisfies z.ZodType<Workspace>

const outputs = {
  ProgressPreview: z.object({
    version: z.int().positive(),
    draft: draftSchema,
    changes: z.array(z.string()),
    nextAction: z.string(),
  }),
  Health: z.object({ ok: z.literal(true) }),
  Workspace: workspace,
  Application: application,
  History: z.array(history),
  ImportResult: z.object({ importId: z.uuid() }),
  UndoResult: z.object({ deleted: z.int(), skipped: z.int() }),
}

const registry = z.registry<{ id: string }>()
const contracts = {
  ...inputs,
  ...outputs,
  Profile: profile,
  Notice: notice,
  Activity: activitySchema,
  Step: stepSchema,
  HistoryItem: history,
  Failure: z.object({ message: z.string() }),
}
for (const [id, schema] of Object.entries(contracts)) registry.add(schema, { id })

const ref = (id: string) => '#/components/schemas/' + id

export type InputOf<K extends keyof typeof inputs> = z.infer<(typeof inputs)[K]>
export class SchemaPipe implements PipeTransform {
  constructor(private readonly schema: z.ZodType) {}
  transform(value: unknown) {
    return this.schema.parse(value)
  }
}

const JsonBody = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<Request>().body,
)

// Register the very same contract for runtime validation and generated clients.
export function Input(name: keyof typeof inputs): ParameterDecorator {
  return (target, key, index) => {
    if (key === undefined) throw new Error('Input must decorate a controller method')
    const descriptor = Object.getOwnPropertyDescriptor(target, key)!
    ApiBody({ schema: { $ref: ref(name) } })(target, key, descriptor)
    JsonBody(new SchemaPipe(inputs[name]))(target, key, index)
  }
}

export const Output = (name: keyof typeof outputs) => ApiOkResponse({ schema: { $ref: ref(name) } })

export function createDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('OfferMaster')
    .setVersion('0.1.0')
    .setOpenAPIVersion('3.1.0')
    .addGlobalResponse({
      status: 'default',
      description: '请求失败',
      schema: { $ref: ref('Failure') },
    })
    .addCookieAuth('om_session', undefined, 'session')
    .build()
  const doc = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (_controller, method) => method,
  })
  const { schemas } = z.toJSONSchema(registry, { io: 'input', uri: ref })
  // The components inherit OpenAPI's dialect and all references resolve at the document root.
  for (const schema of Object.values(schemas)) {
    delete schema.$schema
    delete schema.$id
  }
  type Schemas = NonNullable<OpenAPIObject['components']>['schemas']
  doc.components = { ...doc.components, schemas: schemas as Schemas }
  return doc
}
