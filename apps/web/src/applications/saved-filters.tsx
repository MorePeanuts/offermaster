import { Button } from 'antd'
import { useEffect, useState } from 'react'
import { Bookmark, X } from 'lucide-react'
import { z } from 'zod'
import { stages, types } from '@offermaster/contracts'
import { initialFilter, statuses, type Filter } from './logic'

// Only retain fixed choices. Search terms, plans and next steps may contain private data.
const allowed = z.object({
  stage: z.enum(['', ...stages]),
  type: z.enum(['', ...types]),
  time: z.enum(['', 'week', 'idle']),
  status: z.enum(['', 'open', 'active', 'paused', 'closed']),
})

export const choices = { week: '本周日程', idle: '7 天无进展' }
type Preset = z.infer<typeof allowed>
const statusNames = { ...statuses, '': '所有状态', open: '未结束' }

function label(p: Preset) {
  return [p.type, p.stage, p.time && choices[p.time], statusNames[p.status]]
    .filter(Boolean)
    .join(' · ')
}

interface Props {
  email: string
  filter: Filter
  apply: (filter: Filter) => void
  notify: (message: string) => void
}

export function SavedFilters({ email, filter, apply, notify }: Props) {
  const [key, setKey] = useState('')
  const [items, setItems] = useState<Preset[]>([])
  const current = allowed.parse(filter)
  const saved = items.some((p) => label(p) === label(current))
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email))
        if (!active) return
        const key = 'offermaster:filter:' + Array.from(new Uint8Array(hash)).join('-')
        const items = allowed.array().safeParse(JSON.parse(localStorage.getItem(key) || '[]'))
        setItems(items.success ? items.data : [])
        setKey(key)
      } catch {
        if (active) notify('此浏览器暂不支持保存筛选')
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [email, notify])

  function store(items: Preset[]) {
    try {
      localStorage.setItem(key, JSON.stringify(items))
      setItems(items)
    } catch {
      notify('无法在当前浏览器保存筛选')
    }
  }

  return (
    <>
      <Button disabled={!key || saved} onClick={() => store([...items, current])}>
        <Bookmark size={14} />
        {saved ? '已保存' : '保存筛选'}
      </Button>
      <small>仅在此浏览器保存类型、状态、阶段和时间。</small>
      {items.length > 0 && (
        <div className="om-saved om-inline">
          {items.map((p) => (
            <div key={label(p)}>
              <Button size="small" type="text" onClick={() => apply({ ...initialFilter, ...p })}>
                {label(p)}
              </Button>
              <Button
                size="small"
                type="text"
                aria-label={'移除筛选 ' + label(p)}
                onClick={() => store(items.filter((v) => v !== p))}
              >
                <X size={13} />
              </Button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
