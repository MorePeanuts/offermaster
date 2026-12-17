import { randomUUID } from 'node:crypto'
import { nextAction, planProgress, ProgressError, withNamedStep } from '@offermaster/domain'
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import {
  draftSchema,
  type Application,
  type Draft,
  type HistoryItem,
  type Workspace,
} from '@offermaster/contracts'
import {
  createApplication,
  readDraft,
  syncSteps,
  syncActivities,
  includeActivities,
  syncSchedule,
  type Prisma,
  type PrismaClient,
} from '@offermaster/db'
import { DATABASE, Mail } from '../infrastructure.module.js'
import type { InputOf } from '../openapi.js'

type Transaction = Prisma.TransactionClient
type ApplicationRow = Prisma.ApplicationGetPayload<{}>

function serialize(row: ApplicationRow, draft: Draft): Application {
  return {
    ...draft,
    id: row.id,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    importId: row.importId ?? undefined,
  }
}

// Prisma JSON fields require an indexable object, including every nested activity.
function documentOf(draft: Draft): Prisma.InputJsonObject {
  return {
    ...draft,
    steps: draft.steps.map((step) => ({ ...step })),
    activities: draft.activities.map((activity) => ({ ...activity })),
  }
}

const bulkOptions = { timeout: 60_000 }
const stale = () => new ConflictException('申请已更新，请刷新后重试')

function review(app: Application, input: InputOf<'Progress'>, now: Date) {
  if (app.version !== input.version) throw stale()
  try {
    const plan = planProgress(app, input, now.toISOString())
    return {
      ...plan,
      version: app.version,
      nextAction: nextAction({ ...plan.draft, updatedAt: now.toISOString() }, now.getTime()),
    }
  } catch (error) {
    if (error instanceof ProgressError) throw new BadRequestException(error.message)
    throw error
  }
}

@Injectable()
export class ApplicationsService {
  constructor(
    @Inject(DATABASE) private readonly db: PrismaClient,
    @Inject(Mail) private readonly mail: Mail,
  ) {}

  async workspace(ownerId: string): Promise<Workspace> {
    const [user, apps, notices] = await this.db.$transaction(
      [
        this.db.user.findUniqueOrThrow({
          where: { id: ownerId },
          select: { email: true, timezone: true, verifiedFor: true, emailEnabled: true },
        }),
        this.db.application.findMany({
          where: { ownerId },
          include: includeActivities,
          orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        }),
        this.db.reminder.findMany({
          where: { ownerId, noticeAt: { not: null }, status: { not: 'cancelled' } },
          orderBy: { noticeAt: 'desc' },
          take: 200,
          select: { id: true, appId: true, title: true, noticeAt: true, isRead: true },
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    )
    const verified = user.verifiedFor === this.mail.mode
    return {
      mailMode: this.mail.mode,
      user: {
        email: user.email,
        timezone: user.timezone,
        verified,
        emailEnabled: user.emailEnabled && verified,
      },
      apps: apps.map((row) => serialize(row, readDraft(row))),
      notices: notices.map((row) => ({
        id: row.id,
        appId: row.appId,
        title: row.title ?? '',
        at: row.noticeAt!.toISOString(),
        read: row.isRead,
      })),
    }
  }

  async read(ownerId: string, { id }: InputOf<'Read'>) {
    await this.db.reminder.updateMany({
      where: { ownerId, id, noticeAt: { not: null }, isRead: false },
      data: { isRead: true },
    })
  }

  async history(ownerId: string, appId: string): Promise<HistoryItem[]> {
    const rows = await this.db.history.findMany({
      where: { ownerId, appId },
      orderBy: { version: 'desc' },
    })
    if (!rows.length) throw new NotFoundException('申请不存在')
    return rows.map(({ id, at, label, snapshot, version }) => ({
      id,
      at: at.toISOString(),
      label,
      snapshot: withNamedStep(
        draftSchema.parse({ steps: [], ...(snapshot as object) }),
        at.toISOString(),
        id,
      ),
      version,
    }))
  }

  private async record(
    tx: Transaction,
    row: ApplicationRow,
    draft: Draft,
    label: string,
    previous?: Draft,
  ) {
    const app = serialize(row, draft)
    await tx.history.create({
      data: {
        ownerId: row.ownerId,
        appId: app.id,
        version: app.version,
        label,
        snapshot: documentOf(draft),
      },
      select: { id: true },
    })
    await syncSchedule(tx, row.ownerId, app, previous?.activities ?? [])
    return app
  }

  private async insert(tx: Transaction, ownerId: string, draft: Draft, importId?: string) {
    draft = draftSchema.parse(withNamedStep(draft, new Date().toISOString(), randomUUID()))
    const row = await tx.application.create({
      data: createApplication(ownerId, draft, importId),
    })
    return this.record(tx, row, draft, importId ? '从表格导入' : '创建申请')
  }

  create(ownerId: string, draft: Draft) {
    return this.db.$transaction((tx) => this.insert(tx, ownerId, draft))
  }

  async preview(ownerId: string, id: string, input: InputOf<'Progress'>) {
    const row = await this.db.application.findUnique({
      include: includeActivities,
      where: { ownerId_id: { ownerId, id } },
    })
    if (!row) throw new NotFoundException('申请不存在')
    return review(serialize(row, readDraft(row)), input, new Date())
  }

  private async edit(
    tx: Transaction,
    ownerId: string,
    id: string,
    input: InputOf<'Edit'> | InputOf<'Progress'>,
  ) {
    const previous = await tx.application.findUnique({
      include: includeActivities,
      where: { ownerId_id: { ownerId, id } },
    })
    if (!previous) throw new NotFoundException('申请不存在')
    if (previous.version !== input.version) throw stale()
    const before = readDraft(previous)
    const now = new Date()
    let draft: Draft
    let label: string
    if ('decision' in input) {
      const plan = review(serialize(previous, before), input, now)
      draft = plan.draft
      label = plan.changes.join(' · ').slice(0, 200)
    } else {
      draft = draftSchema.parse(withNamedStep(input.draft, now.toISOString(), randomUUID()))
      label = input.label
    }
    const { activities, steps, ...fields } = draft
    // Compare-and-swap inside the UPDATE, so an edit racing this read cannot be overwritten.
    const [updated] = await tx.application.updateManyAndReturn({
      where: { ownerId, id, version: input.version },
      data: { ...fields, version: { increment: 1 }, updatedAt: now },
    })
    if (!updated) throw stale()
    await syncSteps(tx, ownerId, id, before.steps, steps)
    await syncActivities(tx, ownerId, id, before.activities, activities)
    return this.record(tx, updated, draft, label, before)
  }

  update(ownerId: string, id: string, input: InputOf<'Edit'> | InputOf<'Progress'>) {
    return this.db.$transaction((tx) => this.edit(tx, ownerId, id, input))
  }

  async delete(ownerId: string, id: string, { version }: InputOf<'Delete'>) {
    const { count } = await this.db.application.deleteMany({ where: { ownerId, id, version } })
    if (count) return
    if (await this.db.application.count({ where: { ownerId, id } })) throw stale()
    throw new NotFoundException('申请不存在')
  }

  async batch(ownerId: string, { items }: InputOf<'Batch'>) {
    const sorted = items.toSorted((a, b) => a.id.localeCompare(b.id))
    await this.db.$transaction(async (tx) => {
      for (const item of sorted) await this.edit(tx, ownerId, item.id, item)
    }, bulkOptions)
  }

  async import(ownerId: string, { items }: InputOf<'Import'>) {
    const importId = randomUUID()
    await this.db.$transaction(async (tx) => {
      for (const draft of items) await this.insert(tx, ownerId, draft, importId)
    }, bulkOptions)
    return { importId }
  }

  undoImport(ownerId: string, { importId }: InputOf<'UndoImport'>) {
    return this.db.$transaction(async (tx) => {
      // Acquire locks in batch-edit order and check version at deletion time.
      const imported = await tx.application.findMany({
        where: { ownerId, importId },
        select: { id: true },
        orderBy: { id: 'asc' },
      })
      let deleted = 0
      for (const { id } of imported) {
        const row = await tx.application.deleteMany({
          where: { ownerId, id, importId, version: 1 },
        })
        deleted += row.count
      }
      return { deleted, skipped: imported.length - deleted }
    }, bulkOptions)
  }
}
