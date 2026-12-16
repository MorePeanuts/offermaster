import { DateTime } from 'luxon'
import type { Pool } from 'pg'
import type { Activity, Draft } from '@offermaster/contracts'
import { dateMs, targetMs } from '@offermaster/domain'
import { transaction } from './db.js'
import { mailMode, type SendEmail } from '@offermaster/integrations'

interface Job {
  id: string
  activity_id: string
  draft: Draft
  newer: boolean
  expired: boolean
  email_enabled: boolean
  attempts: number
  due_at: Date
}

export function reminderText(draft: Draft, activity: Activity, due: Date) {
  const what = {
    event: '开始',
    window: activity.duration ? '最晚开始' : '窗口截止',
    deadline: '截止',
    followup: '跟进',
  }[activity.kind]
  const target = DateTime.fromMillis(targetMs(activity), { zone: activity.timezone })
  const when = activity.dateOnly
    ? target.toFormat('yyyy-MM-dd')
    : target.toFormat('yyyy-MM-dd HH:mm') + ' ' + activity.timezone
  const opening =
    activity.kind === 'window' &&
    activity.remindOnOpen &&
    +due === dateMs(activity.start, activity.timezone)
  return [draft.company, draft.role, activity.title, opening ? '窗口已开放' : '', when + ' ' + what]
    .filter(Boolean)
    .join(' · ')
}

async function claim(pool: Pool, mode: string) {
  return transaction(pool, async (db) => {
    // Older offsets stay merged across restarts, even if a newer one has
    // already been sent. Expired tasks surface as inbox-only overdue entries.
    const { rows } = await db.query<Job>(
      `
      SELECT r.id,r.activity_id,r.attempts,r.due_at,a.draft,u.email_enabled AND u.verified_for=$1 AS email_enabled,
             r.expires_at<=now() AS expired, EXISTS (
        SELECT 1 FROM reminders n
        WHERE (n.owner_id,n.app_id,n.activity_id,n.revision) =
              (r.owner_id,r.app_id,r.activity_id,r.revision)
        AND n.due_at>r.due_at AND n.due_at<=now()
      ) AS newer
      FROM reminders r JOIN users u ON u.id=r.owner_id
      JOIN applications a ON (a.owner_id,a.id)=(r.owner_id,r.app_id)
      WHERE r.status IN ('pending','sending') AND r.run_at<=now()
      ORDER BY r.run_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED`,
      [mode],
    )
    const job = rows[0]
    if (!job) return null
    const activity = job.draft.activities.find((x) => x.id === job.activity_id)
    if (!activity || activity.status !== 'pending' || job.newer) {
      await db.query("UPDATE reminders SET status='merged',token=NULL WHERE id=$1", [job.id])
      return { id: job.id }
    }
    const title = reminderText(job.draft, activity, job.due_at)
    const status = job.expired
      ? 'expired'
      : !job.email_enabled
        ? 'inbox'
        : job.attempts >= 4
          ? 'failed'
          : 'sending'
    const prefix = job.expired ? '已到期 · ' : status === 'failed' ? '邮件未送达 · ' : ''
    const result = await db.query(
      `UPDATE reminders SET notice_at=coalesce(notice_at,now()),title=$2,status=$3,
       run_at=now()+interval '90 seconds',
       attempts=attempts+1,token=CASE WHEN $3='sending' THEN gen_random_uuid() END
       WHERE id=$1 RETURNING token`,
      [job.id, prefix + title, status],
    )
    return { id: job.id, token: result.rows[0].token as string | null, title }
  })
}

// One job per claim avoids consuming other jobs' leases during SMTP latency.
// The stable reminder ID fences retries. SMTP can still accept a message just
// before a timeout; no external SMTP provider can promise exactly-once delivery.
export async function deliverOne(pool: Pool, send?: SendEmail): Promise<boolean> {
  const job = await claim(pool, mailMode(send))
  if (!job) return false
  if (!job.token) return true
  const params = [job.id, job.token]
  const { rows } = await pool.query(
    `SELECT u.email FROM reminders r JOIN users u ON u.id=r.owner_id
     WHERE r.id=$1 AND r.token=$2 AND u.verified_for=$3 AND u.email_enabled
       AND r.expires_at>now() AND r.run_at>now()`,
    [...params, mailMode(send)],
  )
  if (!rows.length) {
    await pool.query(
      "UPDATE reminders SET status='inbox',token=NULL WHERE id=$1 AND token=$2 AND run_at>now()",
      params,
    )
    return true
  }
  try {
    if (!send) throw new Error('SMTP not configured')
    await send(rows[0].email, 'OfferMaster 求职日程提醒', job.title)
  } catch {
    await pool.query(
      `UPDATE reminders SET token=NULL,
       status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'pending' END,
       run_at=now()+interval '15 seconds'*power(4,attempts-1),
       title=CASE WHEN attempts>=4 THEN '邮件发送失败 · '||title ELSE title END,
       is_read=CASE WHEN attempts>=4 THEN false ELSE is_read END
       WHERE id=$1 AND token=$2`,
      params,
    )
    return true
  }
  await pool.query("UPDATE reminders SET status='sent',token=NULL WHERE id=$1 AND token=$2", params)
  return true
}
