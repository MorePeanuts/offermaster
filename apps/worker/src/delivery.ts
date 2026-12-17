import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'
import { readActivity, type PrismaClient } from '@offermaster/db'
import type { Activity, Draft } from '@offermaster/contracts'
import { dateMs, targetMs } from '@offermaster/domain'
import { mailMode, type SendEmail } from '@offermaster/integrations'

interface Job {
  id: string
  activity_id: string
  company: string
  role: string
  owner_id: string
  app_id: string
  newer: boolean
  expired: boolean
  email_enabled: boolean
  attempts: number
  claimed_at: Date
  notice_at: Date | null
  due_at: Date
}

export function reminderText(
  draft: Pick<Draft, 'company' | 'role'>,
  activity: Activity,
  due: Date,
) {
  const what = {
    event: '开始',
    window: activity.reservedAt ? '预留作答开始' : activity.duration ? '最晚开始' : '窗口截止',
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

async function claim(db: PrismaClient, mode: string, reminderId?: string) {
  return db.$transaction(async (tx) => {
    // A row may be cancelled, rescheduled, already claimed or deleted between
    // enqueue and execution. A stale job must never pick up a different row.
    const [job] = await tx.$queryRaw<Job[]>`
      SELECT r.id,r.activity_id,r.attempts,r.due_at,r.notice_at,now() AS claimed_at,
             a.company,a.role,r.owner_id,r.app_id,u.email_enabled AND u.verified_for=${mode} AS email_enabled,
             r.expires_at<=now() AS expired, EXISTS (
        SELECT 1 FROM reminders n
        WHERE (n.owner_id,n.app_id,n.activity_id,n.revision) =
              (r.owner_id,r.app_id,r.activity_id,r.revision)
        AND n.due_at>r.due_at AND n.due_at<=now()
      ) AS newer
      FROM reminders r JOIN users u ON u.id=r.owner_id
      JOIN applications a ON (a.owner_id,a.id)=(r.owner_id,r.app_id)
      WHERE r.status IN ('pending','sending') AND r.run_at<=now()
        AND (${reminderId ?? null}::uuid IS NULL OR r.id=${reminderId ?? null}::uuid)
      ORDER BY r.run_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED`
    if (!job) return null
    const where = { id: job.id }
    const row = await tx.activity.findUnique({
      where: {
        ownerId_appId_id: { ownerId: job.owner_id, appId: job.app_id, id: job.activity_id },
      },
    })
    const activity = row && readActivity(row)
    if (!activity || activity.status !== 'pending' || job.newer) {
      await tx.reminder.update({ where, data: { status: 'merged', token: null } })
      return { id: job.id }
    }

    const status = job.expired
      ? 'expired'
      : !job.email_enabled
        ? 'inbox'
        : job.attempts >= 4
          ? 'failed'
          : 'sending'
    const prefix = job.expired ? '已到期 · ' : status === 'failed' ? '邮件未送达 · ' : ''
    const title = prefix + reminderText(job, activity, job.due_at)
    const token = status === 'sending' ? randomUUID() : null
    const attempts = job.attempts + 1
    await tx.reminder.update({
      where,
      data: {
        noticeAt: job.notice_at ?? job.claimed_at,
        title,
        status,
        attempts,
        token,
        runAt: new Date(job.claimed_at.getTime() + 90_000),
      },
    })
    return { id: job.id, token, title, attempts }
  })
}

// pg-boss supplies an ID for every delivery. A business lease also fences
// in-flight completion after a schedule edit or a stalled worker's recovery.
// An SMTP relay may accept a message just before a network timeout.
export async function deliverOne(
  db: PrismaClient,
  send?: SendEmail,
  reminderId?: string,
): Promise<boolean> {
  const mode = mailMode(send)
  const job = await claim(db, mode, reminderId)
  if (!job) return false
  if (!job.token) return true
  const lease = { id: job.id, token: job.token, status: 'sending' }
  const now = new Date()
  const active = await db.reminder.findFirst({
    where: {
      ...lease,
      expiresAt: { gt: now },
      runAt: { gt: now },
      application: { owner: { verifiedFor: mode, emailEnabled: true } },
    },
    select: { application: { select: { owner: { select: { email: true } } } } },
  })
  if (!active) {
    await db.reminder.updateMany({
      where: { ...lease, runAt: { gt: now } },
      data: { status: 'inbox', token: null },
    })
    return true
  }
  try {
    if (!send) throw new Error('SMTP not configured')
    await send(active.application.owner.email, 'OfferMaster 求职日程提醒', job.title)
  } catch {
    const failed = job.attempts >= 4
    await db.reminder.updateMany({
      where: lease,
      data: {
        token: null,
        ...(failed
          ? { status: 'failed', title: '邮件发送失败 · ' + job.title, isRead: false }
          : { status: 'pending', runAt: new Date(Date.now() + 15_000 * 4 ** (job.attempts - 1)) }),
      },
    })
    return true
  }
  await db.reminder.updateMany({ where: lease, data: { status: 'sent', token: null } })
  return true
}
