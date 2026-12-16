import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Application, Draft } from '@offermaster/contracts'
import { api, ApiError, cleanDraft } from './client'
import type { Update } from './props'

const workspaceKey = ['workspace'] as const

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      // A delayed replay could run a write under a different session or with an obsolete version.
      mutations: { retry: false, networkMode: 'always', gcTime: 0 },
    },
  })
}

export function useWorkspace() {
  return useQuery({
    queryKey: workspaceKey,
    queryFn: async ({ signal }) => {
      try {
        return await api.workspace(signal)
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null
        throw error
      }
    },
    refetchInterval: (query) => (query.state.data ? 15_000 : false),
    refetchOnWindowFocus: 'always',
  })
}

export function useHistory(app: Application) {
  const client = useQueryClient()
  return useQuery({
    // Snapshots are immutable. A version change unmounts and cancels the old request.
    queryKey: ['history', app.id, app.version],
    queryFn: async ({ signal }) => {
      try {
        return await api.history(app.id, signal)
      } catch (error) {
        if (error instanceof ApiError && [401, 404].includes(error.status)) {
          void client.invalidateQueries({ queryKey: workspaceKey })
        }
        throw error
      }
    },
    staleTime: Infinity,
    select: newestFirst,
  })
}

function newestFirst(entries: Awaited<ReturnType<typeof api.history>>) {
  return [...entries].sort((a, b) => b.version - a.version)
}

// Login, settings and application writes all affect the workspace projection.
// Invalidate on failed writes, too: another device may have won a version conflict,
// or the network may have failed after the transaction committed.
export function useWorkspaceMutation<Input, Output>(run: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSettled: () => client.invalidateQueries({ queryKey: workspaceKey }),
  })
}

interface Save {
  draft: Draft
  app?: Application
  label?: string
}

export function useApplicationActions() {
  const save = useWorkspaceMutation(({ draft, app, label = '编辑申请' }: Save) =>
    app
      ? api.update(app.id, { version: app.version, draft: cleanDraft(draft), label })
      : api.create(cleanDraft(draft)),
  )
  const remove = useWorkspaceMutation((app: Application) =>
    api.remove(app.id, { version: app.version }),
  )
  const batch = useWorkspaceMutation((items: Update[]) =>
    api.batch({ items: items.map((item) => ({ ...item, draft: cleanDraft(item.draft) })) }),
  )
  const apply = useWorkspaceMutation((items: Draft[]) => api.importApps({ items }))
  const undo = useWorkspaceMutation((importId: string) => api.undoImport({ importId }))
  const read = useWorkspaceMutation((id?: string) => api.read({ id }))

  return {
    save: (draft: Draft, app?: Application, label?: string) =>
      save.mutateAsync({ draft, app, label }),
    remove: remove.mutateAsync,
    batch: batch.mutateAsync,
    apply: apply.mutateAsync,
    undo: undo.mutateAsync,
    read: read.mutateAsync,
  }
}

// Clear protected data immediately on sign-out, even if the next read fails.
export function useLogout() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.logout(),
    onSettled: async (_, error) => {
      if (error && !(error instanceof ApiError && error.status === 401)) return
      await client.cancelQueries()
      client.setQueryData(workspaceKey, null)
      client.removeQueries({ queryKey: ['history'] })
    },
  })
}
