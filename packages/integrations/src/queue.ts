import { PgBoss } from 'pg-boss'

const queue = 'reminder-delivery'
interface Payload {
  reminderId: string
}

/**
 * An id stays exclusive until its job has completed or failed. The application
 * outbox owns SMTP backoff, so a pg-boss retry cannot bypass that backoff.
 */
export async function openReminderQueue(connectionString: string, schema = 'pgboss') {
  const boss = new PgBoss({ connectionString, schema })
  boss.on('error', (err) => console.error('Reminder queue error', err.name))

  try {
    await boss.start()
    await boss.createQueue(queue, {
      policy: 'exclusive',
      retryLimit: 0,
      expireInSeconds: 90,
    })
  } catch (error) {
    await boss.stop()
    throw error
  }

  return {
    async publish(ids: string[]) {
      if (!ids.length) return
      await boss.insert(
        queue,
        ids.map((reminderId) => ({
          data: { reminderId },
          singletonKey: reminderId,
        })),
      )
    },
    async consume(deliver: (id: string) => Promise<void>) {
      await boss.work<Payload>(
        queue,
        { pollingIntervalSeconds: 1, localConcurrency: 4, batchSize: 1 },
        async ([job]) => {
          if (typeof job.data?.reminderId !== 'string') throw new Error('Missing reminder ID')
          try {
            await deliver(job.data.reminderId)
          } catch (error) {
            // pg-boss persists thrown errors as job output. Never store the
            // Prisma invocation or SMTP diagnostics in that second location.
            console.error(
              'Reminder job failed',
              job.id,
              error instanceof Error ? error.name : 'unknown',
            )
            throw new Error('Reminder delivery failed')
          }
        },
      )
    },
    stop: () => boss.stop({ graceful: true, timeout: 30_000 }),
  }
}

export type ReminderQueue = Awaited<ReturnType<typeof openReminderQueue>>
