import { targetMs } from '@offermaster/domain'
import { DateTime } from 'luxon'
import type { Activity } from '@offermaster/contracts'

export const kindLabels = {
  event: '固定场次',
  window: '时间窗口',
  deadline: '截止任务',
  followup: '自主跟进',
}
export const statusLabels = { pending: '待处理', done: '已完成', cancelled: '已取消' }

export {
  type Entry,
  entriesOf,
  replaceActivity,
  section,
  dateSpan,
  conflictChecker,
  postpone,
} from '@offermaster/domain'

export function activityText(a: Activity, zone: string): string {
  const date = DateTime.fromMillis(targetMs(a), { zone: a.dateOnly ? a.timezone : zone })
  const suffix = a.reservedAt
    ? ' 预留作答'
    : a.kind === 'window' && a.duration
      ? ' 最晚开始'
      : a.kind === 'deadline' || a.kind === 'window'
        ? ' 截止'
        : a.kind === 'followup'
          ? ' 跟进'
          : ''
  return date.toFormat(a.dateOnly ? 'M/d' : 'M/d HH:mm') + suffix
}
