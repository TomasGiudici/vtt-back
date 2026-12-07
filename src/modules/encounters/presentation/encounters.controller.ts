import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger'
import { Actor, AuthGuard } from '../../auth/presentation/auth.guard'
import { parse, resourceId } from '../../../shared/http/validation'
import { maxUpload, Upload } from '../../../shared/files'

const fileLimits = { limits: { fileSize: maxUpload, files: 1, fields: 3, fieldSize: 8192 } }
const file = { type: 'string', format: 'binary' } as const

import { encounterInput, encounterUpdate } from './encounters.dto'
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
  constructor(private readonly board: EncountersService) {}

  @Get()
  list(@Actor() actor: string) { return this.board.listEncounters(actor) }

  @Post()
  @ApiBody({ schema: encounterSchema })
  create(@Actor() actor: string, @Body() body: unknown) {
    return this.board.createEncounter(actor, parse(encounterInput, body))
  }

  @Get(':id')
  get(@Actor() actor: string, @Param('id') id: string) { return this.board.getEncounter(actor, parse(resourceId, id)) }

  @Put(':id')
  @ApiBody({ schema: { ...encounterSchema, required: [...encounterSchema.required, 'revision'] } })
  update(@Actor() actor: string, @Param('id') id: string, @Body() body: unknown) {
    const { revision, ...input } = parse(encounterUpdate, body)
    return this.board.saveEncounter(actor, parse(resourceId, id), input, revision)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Actor() actor: string, @Param('id') id: string) { return this.board.removeEncounter(actor, parse(resourceId, id)) }

  @Post('portraits')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['image'], properties: { image: file } } })
  @UseInterceptors(FileInterceptor('image', fileLimits))
  portrait(@Actor() actor: string, @UploadedFile() image?: Upload) {
    return this.board.uploadTokenImage(actor, image)
  }
}
