import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common'
import type { Response } from 'express'
import { ZodError } from 'zod'

@Catch()
export class HttpErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    if (error instanceof HttpException) {
      res.status(error.getStatus()).json({ message: error.message })
      return
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0]
      const hint = issue.code === 'custom' ? issue.message : '请检查必填项、格式或长度'
      res.status(400).json({ message: `${hint}（${issue.path.join('.') || '输入数据'}）` })
      return
    }
    const status = error instanceof Error && 'status' in error ? error.status : null
    if (status === 413 || status === 400) {
      res
        .status(status)
        .json({ message: status === 413 ? '单次提交不能超过 5 MB' : '请求数据格式有误' })
      return
    }
    // Avoid leaking credentials or submitted data in Prisma exception text.
    Logger.error('Unhandled request error: ' + (error instanceof Error ? error.name : 'unknown'))
    res.status(500).json({ message: '服务器错误，请稍后重试' })
  }
}
