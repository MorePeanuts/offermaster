import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { AccessController, AccountController } from './auth.controller.js'
import { AuthService } from './auth.service.js'
import { MailThrottle, SessionGuard } from './session.guard.js'

@Module({
  controllers: [AccessController, AccountController],
  providers: [AuthService, MailThrottle, { provide: APP_GUARD, useClass: SessionGuard }],
})
export class AuthModule {}
