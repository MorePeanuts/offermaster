import createClient from 'openapi-fetch'
import type { paths, components } from '@offermaster/contracts/api'
import {
  emptyDraft,
  type Application,
  type Draft,
  type HistoryItem,
  type Workspace,
} from '@offermaster/contracts'

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

const client = createClient<paths>({
  fetch: async (request) => {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45000)])
    let response: Response
    try {
      response = await fetch(request, { signal })
    } catch (error) {
      if (request.signal.aborted) throw error
      throw new ApiError('网络连接失败，请检查服务器状态并刷新确认结果', 0)
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw new ApiError(body?.message || '操作失败，请重试', response.status)
    }
    return response
  },
})

type Schema = components['schemas']
async function payload<T>(result: Promise<{ data?: T }>): Promise<T> {
  const { data } = await result
  if (data === undefined) throw new ApiError('服务器未返回所需数据', 502)
  return data
}
async function noContent(result: Promise<unknown>) {
  await result
}
const pathParams = (id: string) => ({ path: { id } })

export const api = {
  workspace: (signal?: AbortSignal): Promise<Workspace> =>
    payload(client.GET('/api/workspace', { signal })),
  history: (id: string, signal?: AbortSignal): Promise<HistoryItem[]> =>
    payload(client.GET('/api/apps/{id}/history', { params: pathParams(id), signal })),
  login: (body: Schema['Credentials']) => noContent(client.POST('/api/login', { body })),
  register: (body: Schema['Credentials']) => noContent(client.POST('/api/register', { body })),
  logout: () => noContent(client.POST('/api/logout', { body: {} })),
  sendCode: () => noContent(client.POST('/api/send-code', { body: {} })),
  verify: (body: Schema['Verify']) => noContent(client.POST('/api/verify', { body })),
  testEmail: () => noContent(client.POST('/api/test-email', { body: {} })),
  settings: (body: Schema['Settings']) => noContent(client.POST('/api/settings', { body })),
  read: (body: Schema['Read']) => noContent(client.POST('/api/read', { body })),
  progress: (id: string, body: Schema['Progress']): Promise<Application> =>
    payload(client.POST('/api/apps/{id}/progress', { params: pathParams(id), body })),
  create: (body: Draft): Promise<Application> => payload(client.POST('/api/apps', { body })),
  update: (id: string, body: Schema['Edit']): Promise<Application> =>
    payload(client.PUT('/api/apps/{id}', { params: pathParams(id), body })),
  remove: (id: string, body: Schema['Delete']) =>
    noContent(client.DELETE('/api/apps/{id}', { params: pathParams(id), body })),
  batch: (body: Schema['Batch']) => noContent(client.POST('/api/batch', { body })),
  importApps: (body: Schema['Import']) => payload(client.POST('/api/import', { body })),
  undoImport: (body: Schema['UndoImport']) => payload(client.POST('/api/undo-import', { body })),
}
export function cleanDraft(app: Draft): Draft {
  return Object.fromEntries(
    (Object.keys(emptyDraft()) as (keyof Draft)[]).map((k) => [k, app[k]]),
  ) as unknown as Draft
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : '请稍后重试')
