import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { parse } from 'cookie'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import type { Pool } from 'pg'
import { z } from 'zod'
import { HttpError } from './errors.js'
import { mailMode, type SendEmail } from './mail.js'
import { timezone } from './validation.js'

const credentials = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8).max(128),
})
const settings = z.object({ timezone, emailEnabled: z.boolean() })
const cookieName = 'om_session'
const cookieOptions = {
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === 'true',
  sameSite: 'lax' as const,
  path: '/',
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const hash = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })

export function auth(pool: Pool, send?: SendEmail) {
  const routes = Router()
  const mode = mailMode(send)
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 30,
    message: { message: '尝试次数过多，请稍后再试' },
  })

  routes.post(['/register', '/login'], limiter, async (req, res) => {
    const { email, password } = credentials.parse(req.body)
    let owner: string
    if (req.path.toLowerCase().replace(/\/$/, '') === '/register') {
      const salt = randomBytes(16).toString('hex')
      const key = await hash(password, salt)
      const { rows } = await pool.query(
        'INSERT INTO users(email,password_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id',
        [email, salt + ':' + key.toString('hex')],
      )
      if (!rows.length) throw new HttpError(409, '该邮箱已注册，请登录')
      owner = rows[0].id
    } else {
      const { rows } = await pool.query('SELECT id,password_hash FROM users WHERE email=$1', [
        email,
      ])
      const [salt, known] = String(rows[0]?.password_hash ?? 'missing:').split(':')
      const key = await hash(password, salt)
      if (!known || !timingSafeEqual(key, Buffer.from(known, 'hex'))) {
        throw new HttpError(401, '邮箱或密码不正确')
      }
      owner = rows[0].id
    }
    const token = randomBytes(32).toString('hex')
    await pool.query("INSERT INTO sessions VALUES ($1,$2,now()+interval '30 days')", [
      digest(token),
      owner,
    ])
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: 30 * 86400_000 }).sendStatus(204)
  })

  routes.use(async (req, res, next) => {
    const token = parse(req.headers.cookie || '')[cookieName]
    if (!token) throw new HttpError(401, '请登录')
    const session = digest(token)
    const { rows } = await pool.query(
      'SELECT owner_id FROM sessions WHERE digest=$1 AND expires>now()',
      [session],
    )
    if (!rows.length) throw new HttpError(401, '登录已过期')
    res.locals.owner = rows[0].owner_id
    res.locals.session = session
    next()
  })

  routes.post('/logout', async (_req, res) => {
    await pool.query('DELETE FROM sessions WHERE digest=$1', [res.locals.session])
    res.clearCookie(cookieName, cookieOptions).sendStatus(204)
  })

  const mailLimit = rateLimit({
    windowMs: 600_000,
    limit: 5,
    message: { message: '邮件发送过于频繁，请稍后重试' },
    keyGenerator: (_req, res) => res.locals.owner,
  })
  routes.post('/send-code', mailLimit, async (_req, res) => {
    if (!send) throw new HttpError(503, '尚未配置邮件服务')
    const code = randomInt(100000, 1000000).toString()
    const owner = res.locals.owner
    const codeHash = digest(owner + mode + code)
    const { rows } = await pool.query(
      `UPDATE users SET code_digest=$2,code_attempts=0,code_expires=now()+interval '10 minutes'
       WHERE id=$1 RETURNING email`,
      [owner, codeHash],
    )
    try {
      await send(
        rows[0].email,
        'OfferMaster 邮箱验证码',
        `验证码：${code}，10 分钟内有效。请勿转发。`,
      )
    } catch {
      await pool.query('UPDATE users SET code_digest=NULL WHERE id=$1 AND code_digest=$2', [
        owner,
        codeHash,
      ])
      throw new HttpError(502, '验证码发送失败，请检查邮件服务')
    }
    res.sendStatus(204)
  })

  routes.post('/verify', async (req, res) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body)
    const owner = res.locals.owner
    const { rows } = await pool.query(
      `UPDATE users SET code_attempts=code_attempts+1,
        email_enabled=email_enabled AND (verified_for IS NOT DISTINCT FROM $3 OR code_digest<>$2),
        verified_for=CASE WHEN code_digest=$2 THEN $3 ELSE verified_for END,
        code_digest=CASE WHEN code_digest=$2 THEN NULL ELSE code_digest END
       WHERE id=$1 AND code_digest IS NOT NULL AND code_expires>now() AND code_attempts<5
       RETURNING code_digest IS NULL AS correct`,
      [owner, digest(owner + mode + code), mode],
    )
    if (!rows[0]?.correct) throw new HttpError(400, '验证码无效或已过期')
    res.sendStatus(204)
  })

  routes.post('/settings', async (req, res) => {
    const input = settings.parse(req.body)
    if (input.emailEnabled && !send) throw new HttpError(503, '尚未配置邮件服务')
    const result = await pool.query(
      'UPDATE users SET timezone=$2,email_enabled=$3 WHERE id=$1 AND (verified_for=$4 OR NOT $3)',
      [res.locals.owner, input.timezone, input.emailEnabled, mode],
    )
    if (!result.rowCount) throw new HttpError(400, '请先验证邮箱')
    res.sendStatus(204)
  })

  routes.post('/test-email', mailLimit, async (_req, res) => {
    if (!send) throw new HttpError(503, '尚未配置邮件服务')
    const { rows } = await pool.query('SELECT email FROM users WHERE id=$1 AND verified_for=$2', [
      res.locals.owner,
      mode,
    ])
    if (!rows.length) throw new HttpError(400, '请先验证邮箱')
    try {
      await send(rows[0].email, 'OfferMaster 提醒测试', '测试成功。您可以在设置中开启邮件提醒。')
    } catch {
      throw new HttpError(502, '邮件发送失败，请检查邮件服务')
    }
    res.sendStatus(204)
  })
  return routes
}
