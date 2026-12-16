import { emptyDraft, type Draft } from '@offermaster/contracts'

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

export async function api<T = void>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  const res = await fetch('/api/' + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  }).catch(() => {
    throw new ApiError('网络连接失败，请检查服务器状态并刷新确认结果', 0)
  })
  if (!res.ok) {
    const info = await res.json().catch(() => null)
    if (res.status === 401 && !['login', 'workspace'].includes(path))
      window.dispatchEvent(new Event('expired'))
    throw new ApiError(info?.message || '操作失败，请重试', res.status)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

export function cleanDraft(app: Draft): Draft {
  return Object.fromEntries(
    (Object.keys(emptyDraft()) as (keyof Draft)[]).map((k) => [k, app[k]]),
  ) as unknown as Draft
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : '请稍后重试')
