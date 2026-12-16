import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Inject,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import type { PrismaClient } from '@offermaster/db'
import { DATABASE, Mail } from '../infrastructure.module.js'
import type { InputOf } from '../openapi.js'

export const sessionTTL = 30 * 86400_000
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const hash = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })

function newSession() {
  const token = randomBytes(32).toString('hex')
  return { token, session: { digest: digest(token), expires: new Date(Date.now() + sessionTTL) } }
}
export interface Identity {
  ownerId: string
  digest: string
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DATABASE) private readonly db: PrismaClient,
    @Inject(Mail) private readonly mail: Mail,
  ) {}

  async register({ email, password }: InputOf<'Credentials'>) {
    const salt = randomBytes(16).toString('hex')
    const key = await hash(password, salt)
    const { token, session } = newSession()
    try {
      await this.db.user.create({
        data: {
          email,
          passwordHash: salt + ':' + key.toString('hex'),
          sessions: { create: session },
        },
        select: { id: true },
      })
    } catch (e) {
      if (e instanceof Error && 'code' in e && e.code === 'P2002')
        throw new ConflictException('该邮箱已注册，请登录')
      throw e
    }
    return token
  }

  async login({ email, password }: InputOf<'Credentials'>) {
    const user = await this.db.user.findUnique({
      where: { email },
      select: { id: true, passwordHash: true },
    })
    const [salt, known] = (user?.passwordHash ?? 'missing:').split(':')
    const key = await hash(password, salt)
    if (!user || !known || !timingSafeEqual(key, Buffer.from(known, 'hex')))
      throw new UnauthorizedException('邮箱或密码不正确')
    const { token, session } = newSession()
    await this.db.session.create({ data: { ...session, ownerId: user.id } })
    return token
  }

  async authenticate(token?: string): Promise<Identity> {
    if (!token) throw new UnauthorizedException('请登录')
    const session = await this.db.session.findUnique({
      where: { digest: digest(token), expires: { gt: new Date() } },
      select: { ownerId: true, digest: true },
    })
    if (!session) throw new UnauthorizedException('登录已过期')
    return session
  }

  async logout(identity: Identity) {
    await this.db.session.deleteMany({ where: identity })
  }

  async sendCode(owner: string) {
    const { send, mode } = this.mail
    if (!send) throw new ServiceUnavailableException('尚未配置邮件服务')
    const code = randomInt(100000, 1000000).toString()
    const codeDigest = digest(owner + mode + code)
    const { email } = await this.db.user.update({
      where: { id: owner },
      data: { codeDigest, codeExpires: new Date(Date.now() + 600000), codeAttempts: 0 },
      select: { email: true },
    })
    try {
      await send(email, 'OfferMaster 邮箱验证码', `验证码：${code}，10 分钟内有效。请勿转发。`)
    } catch {
      await this.db.user.updateMany({
        where: { id: owner, codeDigest },
        data: { codeDigest: null },
      })
      throw new BadGatewayException('验证码发送失败，请检查邮件服务')
    }
  }

  async verify(owner: string, { code }: InputOf<'Verify'>) {
    const { mode } = this.mail
    // Lock by incrementing first. A failed attempt must still commit; only one request can consume the code.
    const valid = await this.db.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: {
          id: owner,
          codeAttempts: { lt: 5 },
          codeExpires: { gt: new Date() },
          codeDigest: { not: null },
        },
        data: { codeAttempts: { increment: 1 } },
      })
      if (!count) return false
      const user = await tx.user.findUniqueOrThrow({
        where: { id: owner },
        select: { codeDigest: true, verifiedFor: true, emailEnabled: true },
      })
      if (user.codeDigest !== digest(owner + mode + code)) return false
      await tx.user.update({
        where: { id: owner },
        data: {
          codeDigest: null,
          codeExpires: null,
          verifiedFor: mode,
          emailEnabled: user.emailEnabled && user.verifiedFor === mode,
        },
      })
      return true
    })
    if (!valid) throw new BadRequestException('验证码无效或已过期')
  }

  async settings(owner: string, input: InputOf<'Settings'>) {
    if (input.emailEnabled && !this.mail.send)
      throw new ServiceUnavailableException('尚未配置邮件服务')
    const { count } = await this.db.user.updateMany({
      where: { id: owner, ...(input.emailEnabled ? { verifiedFor: this.mail.mode } : {}) },
      data: input,
    })
    if (!count) throw new BadRequestException('请先验证邮箱')
  }

  async testEmail(owner: string) {
    const { send, mode } = this.mail
    if (!send) throw new ServiceUnavailableException('尚未配置邮件服务')
    const user = await this.db.user.findUnique({
      where: { id: owner, verifiedFor: mode },
      select: { email: true },
    })
    if (!user) throw new BadRequestException('请先验证邮箱')
    try {
      await send(user.email, 'OfferMaster 提醒测试', '测试成功。您可以在设置中开启邮件提醒。')
    } catch {
      throw new BadGatewayException('邮件发送失败，请检查邮件服务')
    }
  }
}
