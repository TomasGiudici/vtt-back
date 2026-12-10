import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Sse, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common'
import { filter, interval, map, merge, startWith, Subject, takeUntil, timer } from 'rxjs'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger'
import { Actor, AuthGuard } from '../../auth/presentation/auth.guard'
import { parse, resourceId } from '../../../shared/http/validation'
import { maxUpload, Upload } from '../../../shared/files'

const fileLimits = { limits: { fileSize: maxUpload, files: 1, fields: 3, fieldSize: 8192 } }
const file = { type: 'string', format: 'binary' } as const

import { encounterCreate, encounterUpdate } from './encounters.dto'
import { DragPreview } from './drag-preview'
import { EncountersService } from '../application/encounters.service'

const encounterSchema = {
  type: 'object' as const, required: ['name', 'mapId', 'feetPerPixel', 'grid', 'tokens'],
  properties: { name: { type: 'string' }, mapId: { type: 'string', nullable: true }, feetPerPixel: { type: 'number' },
    grid: { type: 'object', nullable: true }, tokens: { type: 'array', items: { type: 'object' } },
    revision: { type: 'integer' } },
}

@ApiTags('Combates')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('encounters')
export class EncountersController {
  private readonly changes = new Subject<{
    id: string
    board?: Awaited<ReturnType<EncountersService['saveEncounter']>>['board']
  }>()

  constructor(private readonly board: EncountersService, private readonly dragPreview: DragPreview) {}

  @Get()
  list(@Actor() actor: string) { return this.board.listEncounters(actor) }

  @Post()
  @ApiBody({ schema: encounterSchema })
  create(@Actor() actor: string, @Body() body: unknown) {
    const { playerIds, ...input } = parse(encounterCreate, body)
    return this.board.createEncounter(actor, input, playerIds)
  }

  @Get(':id')
  get(@Actor() actor: string, @Param('id') id: string) { return this.board.getEncounter(actor, parse(resourceId, id)) }

  @Post(':id/drag-ticket')
  async dragTicket(@Actor() actor: string, @Param('id') rawId: string) {
    const id = parse(resourceId, rawId)
    const encounter = await this.board.getEncounter(actor, id)
    const isDm = encounter.members.some(member => member.userId === actor && member.role === 'DM')
    return this.dragPreview.issue(id, actor, isDm, encounter.revision, encounter.tokens, destination => this.board.canDrop(actor, id, destination))
  }

  @Sse(':id/events')
  async events(@Actor() actor: string, @Param('id') rawId: string) {
    const id = parse(resourceId, rawId)
    await this.board.getEncounter(actor, id)
    return merge(
      this.changes.pipe(
        filter(change => change.id === id),
        map(change => ({ type: 'changed', data: change.board ?? '1' })),
      ),
      interval(20_000).pipe(map(() => ({ type: 'heartbeat', data: '1' }))),
    ).pipe(startWith({ type: 'changed', data: '1' }), takeUntil(timer(5 * 60_000)))
  }

  @Put(':id')
  @ApiBody({ schema: { ...encounterSchema, required: [...encounterSchema.required, 'revision'] } })
  async update(@Actor() actor: string, @Param('id') id: string, @Body() body: unknown) {
    const { revision, ...input } = parse(encounterUpdate, body)
    const encounterId = parse(resourceId, id)
    const result = await this.board.saveEncounter(actor, encounterId, input, revision)
    this.dragPreview.refreshTokens(encounterId, result.revision, result.tokens)
    this.changes.next({ id: encounterId, board: result.board })
    return { revision: result.revision }
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Actor() actor: string, @Param('id') rawId: string) {
    const id = parse(resourceId, rawId)
    await this.board.removeEncounter(actor, id)
    this.dragPreview.closeRoom(id)
    this.changes.next({ id })
  }

  @Post('portraits')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['image'], properties: { image: file } } })
  @UseInterceptors(FileInterceptor('image', fileLimits))
  portrait(@Actor() actor: string, @UploadedFile() image?: Upload) {
    return this.board.uploadTokenImage(actor, image)
  }
}
