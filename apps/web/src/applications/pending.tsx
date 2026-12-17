import { Checkbox } from 'antd'
import type { Activity } from '@offermaster/contracts'
import { activityText } from '../schedule/logic'

function category(a: Activity) {
  if (/入职|签约|体检|报到|背调|合同/.test(a.title)) return '建议保留'
  if (a.kind === 'followup' || a.kind === 'window' || /面试|笔试|测评|一面|二面|终面/.test(a.title))
    return '建议取消'
  return '请核对'
}

export function suggestedCancellations(items: Activity[]) {
  return items.filter((a) => category(a) === '建议取消').map((a) => a.id)
}

export function PendingReview({
  items,
  zone,
  cancel,
  change,
}: {
  items: Activity[]
  zone: string
  cancel: string[]
  change: (ids: string[]) => void
}) {
  if (!items.length) return null
  const count = items.filter((a) => cancel.includes(a.id)).length
  return (
    <div className="sc-field">
      <strong>勾选要取消的日程，未选项继续提醒</strong>
      {['建议取消', '请核对', '建议保留'].map((group) => {
        const groupItems = items.filter((a) => category(a) === group)
        return groupItems.length ? (
          <div className="sc-field" key={group}>
            <small>{group}</small>
            {groupItems.map((a) => (
              <Checkbox
                key={a.id}
                className="om-cancel"
                checked={cancel.includes(a.id)}
                onChange={(e) =>
                  change(e.target.checked ? [...cancel, a.id] : cancel.filter((id) => id !== a.id))
                }
              >
                {activityText(a, zone)} · {a.title}
              </Checkbox>
            ))}
          </div>
        ) : null
      })}
      <span>
        确认后取消 {count} 项，保留 {items.length - count} 项
      </span>
    </div>
  )
}
