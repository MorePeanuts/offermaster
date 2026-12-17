import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiNoContentResponse, ApiParam, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { CurrentUser } from '../auth/session.guard.js'
import type { Identity } from '../auth/auth.service.js'
import { Input, Output, SchemaPipe, type InputOf } from '../openapi.js'
import { ApplicationsService } from './applications.service.js'

const idPipe = new SchemaPipe(z.uuid())
const idParam = ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })

@ApiTags('求职申请与日程')
@ApiCookieAuth('session')
@Controller()
export class ApplicationsController {
  constructor(@Inject(ApplicationsService) private readonly applications: ApplicationsService) {}

  @Get('workspace')
  @Output('Workspace')
  workspace(@CurrentUser() user: Identity) {
    return this.applications.workspace(user.ownerId)
  }

  @Post('read')
  @HttpCode(204)
  @ApiNoContentResponse()
  readNotices(@CurrentUser() user: Identity, @Input('Read') input: InputOf<'Read'>) {
    return this.applications.read(user.ownerId, input)
  }

  @Post('apps')
  @HttpCode(200)
  @Output('Application')
  createApplication(@CurrentUser() user: Identity, @Input('Draft') input: InputOf<'Draft'>) {
    return this.applications.create(user.ownerId, input)
  }

  @Put('apps/:id')
  @idParam
  @Output('Application')
  updateApplication(
    @CurrentUser() user: Identity,
    @Param('id', idPipe) id: string,
    @Input('Edit') input: InputOf<'Edit'>,
  ) {
    return this.applications.update(user.ownerId, id, input)
  }

  @Post('apps/:id/progress/preview')
  @HttpCode(200)
  @idParam
  @Output('ProgressPreview')
  previewProgress(
    @CurrentUser() user: Identity,
    @Param('id', idPipe) id: string,
    @Input('Progress') input: InputOf<'Progress'>,
  ) {
    return this.applications.preview(user.ownerId, id, input)
  }

  @Post('apps/:id/progress')
  @HttpCode(200)
  @idParam
  @Output('Application')
  advanceApplication(
    @CurrentUser() user: Identity,
    @Param('id', idPipe) id: string,
    @Input('Progress') input: InputOf<'Progress'>,
  ) {
    return this.applications.update(user.ownerId, id, input)
  }

  @Delete('apps/:id')
  @idParam
  @HttpCode(204)
  @ApiNoContentResponse()
  deleteApplication(
    @CurrentUser() user: Identity,
    @Param('id', idPipe) id: string,
    @Input('Delete') input: InputOf<'Delete'>,
  ) {
    return this.applications.delete(user.ownerId, id, input)
  }

  @Get('apps/:id/history')
  @idParam
  @Output('History')
  applicationHistory(@CurrentUser() user: Identity, @Param('id', idPipe) id: string) {
    return this.applications.history(user.ownerId, id)
  }

  @Post('batch')
  @HttpCode(204)
  @ApiNoContentResponse()
  batchUpdate(@CurrentUser() user: Identity, @Input('Batch') input: InputOf<'Batch'>) {
    return this.applications.batch(user.ownerId, input)
  }

  @Post('import')
  @HttpCode(200)
  @Output('ImportResult')
  importApplications(@CurrentUser() user: Identity, @Input('Import') input: InputOf<'Import'>) {
    return this.applications.import(user.ownerId, input)
  }

  @Post('undo-import')
  @HttpCode(200)
  @Output('UndoResult')
  undoImport(@CurrentUser() user: Identity, @Input('UndoImport') input: InputOf<'UndoImport'>) {
    return this.applications.undoImport(user.ownerId, input)
  }
}
