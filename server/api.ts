import express, { type ErrorRequestHandler } from 'express'
import type { Pool } from 'pg'
import { ZodError } from 'zod'
import { auth } from './auth.js'
import { applicationRoutes } from './applications.js'
import { HttpError } from './errors.js'
import { mailMode, type SendEmail } from './mail.js'

export function createApp(pool: Pool, send?: SendEmail) {
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('X-Frame-Options', 'DENY')
    res.set('Referrer-Policy', 'no-referrer')
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    next()
  })
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    // Cross-origin scripts cannot issue JSON requests without a CORS preflight.
    if (
      !['HEAD', 'GET'].includes(req.method) &&
      (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site')
    ) {
      throw new HttpError(415, '请使用同源 JSON 请求')
    }
    next()
  })
  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1')
    res.json({ ok: true })
  })
  app.use(
    '/api',
    express.json({ limit: '5mb' }),
    auth(pool, send),
    applicationRoutes(pool, mailMode(send)),
    (_req, res) => res.status(404).json({ message: '接口不存在' }),
  )
  app.use(express.static('dist/web'))
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof HttpError) res.status(error.status).json({ message: error.message })
    else if (error instanceof ZodError) {
      const issue = error.issues[0]
      const hint = issue.code === 'custom' ? issue.message : '请检查必填项、格式或长度'
      res.status(400).json({ message: `${hint}（${issue.path.join('.') || '输入数据'}）` })
    } else if (error.status === 413) res.status(413).json({ message: '单次提交不能超过 5 MB' })
    else if (error.status === 400 || error.code === '22P05' || error.code === '22P02') {
      res.status(400).json({ message: '请求数据格式有误，或包含不支持的字符' })
    } else {
      console.error('Request error', error.name, error.code)
      res.status(500).json({ message: '服务器错误，请稍后重试' })
    }
  }
  app.use(errors)
  return app
}
