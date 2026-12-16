import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { parse } from 'cookie'
import { rateLimit } from 'express-rate-limit'
import type { Request, Response } from 'express'
import { AuthService, type Identity } from './auth.service.js'

export const SESSION_COOKIE = 'om_session'
const PUBLIC = Symbol('public')
export const Public = () => SetMetadata(PUBLIC, true)

interface SessionRequest extends Request {
  identity: Identity
}
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<SessionRequest>().identity,
)

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    if (this.reflector.get<boolean>(PUBLIC, ctx.getHandler())) return true
    const req = ctx.switchToHttp().getRequest<SessionRequest>()
    req.identity = await this.auth.authenticate(parse(req.headers.cookie ?? '')[SESSION_COOKIE])
    return true
  }
}

// Run after SessionGuard so a user's quota is shared across all their sessions.
@Injectable()
export class MailThrottle implements CanActivate {
  private readonly limit = rateLimit({
    windowMs: 600000,
    limit: 5,
    keyGenerator: (req) => (req as SessionRequest).identity.ownerId,
    handler: (_req, _res, next) => next(new HttpException('邮件发送过于频繁，请稍后重试', 429)),
  })
  canActivate(ctx: ExecutionContext): Promise<boolean> {
    const http = ctx.switchToHttp()
    return new Promise((resolve, reject) => {
      this.limit(http.getRequest<Request>(), http.getResponse<Response>(), (error) =>
        error ? reject(error) : resolve(true),
      )
    })
  }
}
