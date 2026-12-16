import { Controller, HttpCode, Inject, Post, Res, UseGuards } from '@nestjs/common'
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'
import { Input, type InputOf } from '../openapi.js'
import { AuthService, type Identity, sessionTTL } from './auth.service.js'
import { CurrentUser, MailThrottle, Public, SESSION_COOKIE } from './session.guard.js'

const cookieOptions = {
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === 'true',
  sameSite: 'lax' as const,
  path: '/',
}

@ApiTags('身份和会话')
@Controller()
export class AccessController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @HttpCode(204)
  @ApiNoContentResponse()
  async register(
    @Input('Credentials') input: InputOf<'Credentials'>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = await this.auth.register(input)
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: sessionTTL })
  }

  @Public()
  @Post('login')
  @HttpCode(204)
  @ApiNoContentResponse()
  async login(
    @Input('Credentials') input: InputOf<'Credentials'>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = await this.auth.login(input)
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: sessionTTL })
  }

  @ApiCookieAuth('session')
  @Post('logout')
  @HttpCode(204)
  @ApiNoContentResponse()
  async logout(
    @CurrentUser() identity: Identity,
    @Input('Empty') _body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(identity)
    res.clearCookie(SESSION_COOKIE, cookieOptions)
  }
}

@ApiTags('账号与提醒')
@ApiCookieAuth('session')
@Controller()
export class AccountController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post('send-code')
  @UseGuards(MailThrottle)
  @HttpCode(204)
  @ApiNoContentResponse()
  sendCode(@CurrentUser() user: Identity, @Input('Empty') _body: unknown) {
    return this.auth.sendCode(user.ownerId)
  }

  @Post('verify')
  @HttpCode(204)
  @ApiNoContentResponse()
  verify(@CurrentUser() user: Identity, @Input('Verify') input: InputOf<'Verify'>) {
    return this.auth.verify(user.ownerId, input)
  }

  @Post('settings')
  @HttpCode(204)
  @ApiNoContentResponse()
  settings(@CurrentUser() user: Identity, @Input('Settings') input: InputOf<'Settings'>) {
    return this.auth.settings(user.ownerId, input)
  }

  @Post('test-email')
  @UseGuards(MailThrottle)
  @HttpCode(204)
  @ApiNoContentResponse()
  testEmail(@CurrentUser() user: Identity, @Input('Empty') _body: unknown) {
    return this.auth.testEmail(user.ownerId)
  }
}
