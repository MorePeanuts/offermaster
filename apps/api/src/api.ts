import 'reflect-metadata'
import { Controller, Get, Inject, Module, type INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { ApiTags } from '@nestjs/swagger'
import type { PrismaClient } from '@offermaster/db'
import type { SendEmail } from '@offermaster/integrations'
import express, { type RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { AuthModule } from './auth/auth.module.js'
import { Public } from './auth/session.guard.js'
import { ApplicationsModule } from './applications/applications.module.js'
import { DATABASE, InfrastructureModule } from './infrastructure.module.js'
import { HttpErrors } from './errors.js'
import { Output, createDocument } from './openapi.js'

export { createDocument }

@ApiTags('系统')
@Controller()
class HealthController {
  constructor(@Inject(DATABASE) private readonly db: PrismaClient) {}
  @Public()
  @Get('health')
  @Output('Health')
  async health() {
    await this.db.$queryRaw`SELECT 1`
    return { ok: true }
  }
}

@Module({ imports: [AuthModule, ApplicationsModule], controllers: [HealthController] })
class AppModule {}

const headers: RequestHandler = (_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  })
  next()
}

const sameOrigin: RequestHandler = (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (
    !['HEAD', 'GET'].includes(req.method) &&
    (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site')
  ) {
    res.status(415).json({ message: '请使用同源 JSON 请求' })
    return
  }
  next()
}

export async function createApp(db: PrismaClient, send?: SendEmail): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(
    {
      module: AppModule,
      imports: [InfrastructureModule.register(db, send)],
    },
    {
      logger: ['warn', 'error'],
      abortOnError: false,
      bodyParser: false,
    },
  )
  app.disable('x-powered-by')
  // Only Compose exposes this API behind one trusted, same-origin proxy.
  if (process.env.TRUST_PROXY_HOPS === '1') app.set('trust proxy', 1)
  app.setGlobalPrefix('api')
  app.use(headers)
  app.use('/api', sameOrigin, express.json({ limit: '5mb' }))
  app.use(
    ['/api/login', '/api/register'],
    rateLimit({
      windowMs: 60_000,
      limit: 30,
      message: { message: '尝试次数过多，请稍后再试' },
    }),
  )
  app.useGlobalFilters(new HttpErrors())
  const document = createDocument(app)
  app
    .getHttpAdapter()
    .get('/api/openapi.json', (_req, res) => app.getHttpAdapter().reply(res, document, 200))
  return app
}
