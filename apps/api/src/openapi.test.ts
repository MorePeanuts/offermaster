import { createDb } from '@offermaster/db'
import { beforeAll, afterAll, describe, it, expect } from 'vitest'
import { createApp, createDocument } from './api.js'

const db = createDb('postgresql://localhost/offermaster_documentation')
let app: Awaited<ReturnType<typeof createApp>>
let document: ReturnType<typeof createDocument>

beforeAll(async () => {
  app = await createApp(db)
  document = createDocument(app)
})
afterAll(async () => {
  await app?.close()
  await db.$disconnect()
})

describe('跨端 HTTP 契约', () => {
  it('为所有既有请求声明状态码、JSON 数据类型和会话要求', () => {
    const endpoints = [
      ['get', 'health', null, 'Health'],
      ['post', 'register', 'Credentials', null],
      ['post', 'login', 'Credentials', null],
      ['post', 'logout', 'Empty', null],
      ['post', 'send-code', 'Empty', null],
      ['post', 'verify', 'Verify', null],
      ['post', 'test-email', 'Empty', null],
      ['post', 'settings', 'Settings', null],
      ['get', 'workspace', null, 'Workspace'],
      ['post', 'read', 'Read', null],
      ['post', 'apps', 'Draft', 'Application'],
      ['post', 'apps/{id}/progress/preview', 'Progress', 'ProgressPreview'],
      ['post', 'apps/{id}/progress', 'Progress', 'Application'],
      ['put', 'apps/{id}', 'Edit', 'Application'],
      ['delete', 'apps/{id}', 'Delete', null],
      ['get', 'apps/{id}/history', null, 'History'],
      ['post', 'batch', 'Batch', null],
    ] as const
    const content = (schema: string) => ({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/' + schema } } },
    })
    const ids = new Set()
    expect(document.openapi).toBe('3.1.0')
    expect(document.components?.securitySchemes?.session).toMatchObject({
      in: 'cookie',
      name: 'om_session',
      type: 'apiKey',
    })
    for (const [method, path, input, output] of endpoints) {
      const op = document.paths['/api/' + path]?.[method]
      expect(op?.operationId, path).toBeTruthy()
      ids.add(op?.operationId)
      if (input) expect(op?.requestBody, path).toMatchObject({ ...content(input), required: true })
      if (path.includes('{id}'))
        expect(op?.parameters, path).toEqual([
          expect.objectContaining({
            name: 'id',
            in: 'path',
            required: true,
            schema: expect.objectContaining({ format: 'uuid' }),
          }),
        ])
      if (output) expect(op?.responses[200], path).toMatchObject(content(output))
      else expect(op?.responses[204], path).toBeDefined()
      if (['login', 'register', 'health'].includes(path)) expect(op?.security ?? []).toEqual([])
      else expect(op?.security, path).toEqual([{ session: [] }])
    }
    expect(Object.keys(document.paths).sort()).toEqual(
      [...new Set(endpoints.map(([, path]) => '/api/' + path))].sort(),
    )
    expect(ids.size).toBe(endpoints.length)
  })

  it('引用可解析且工作区、时间线与写入接口共享同一日程定义', () => {
    const schemas = document.components?.schemas
    const link = (name: string) => ({ $ref: '#/components/schemas/' + name })
    JSON.stringify(document, (key, value) => {
      if (key === '$ref') {
        expect(value).toMatch(/^#\/components\/schemas\//)
        expect(schemas?.[value.split('/').at(-1)]).toBeDefined()
      }
      return value
    })
    expect(schemas?.ProgressPreview).toMatchObject({
      properties: { warnings: { type: 'array', items: { type: 'string' } } },
    })
    expect(schemas?.Workspace).toMatchObject({
      properties: {
        user: link('Profile'),
        apps: { items: link('Application') },
        notices: { items: link('Notice') },
      },
    })
    expect(schemas?.Draft).toMatchObject({
      properties: { activities: { items: link('Activity') }, steps: { items: link('Step') } },
    })
    expect(schemas?.Application).toMatchObject({
      properties: { activities: { items: link('Activity') }, version: { type: 'integer' } },
    })
    expect(schemas?.HistoryItem).toMatchObject({ properties: { snapshot: link('Draft') } })
    expect(schemas?.Edit).toMatchObject({ properties: { draft: link('Draft') } })
    expect(schemas?.Activity).toMatchObject({
      properties: {
        kind: { enum: ['event', 'window', 'deadline', 'followup'] },
        status: { enum: ['pending', 'done', 'cancelled'] },
      },
    })
  })
})
