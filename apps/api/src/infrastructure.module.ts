import { type DynamicModule, Global, Module } from '@nestjs/common'
import type { PrismaClient } from '@offermaster/db'
import { mailMode, type SendEmail } from '@offermaster/integrations'

export const DATABASE = Symbol('offermaster.prisma')

export class Mail {
  readonly mode: ReturnType<typeof mailMode>
  constructor(readonly send?: SendEmail) {
    this.mode = mailMode(send)
  }
}

@Global()
@Module({})
export class InfrastructureModule {
  static register(db: PrismaClient, send?: SendEmail): DynamicModule {
    return {
      module: InfrastructureModule,
      providers: [
        { provide: DATABASE, useValue: db },
        { provide: Mail, useValue: new Mail(send) },
      ],
      exports: [DATABASE, Mail],
    }
  }
}
