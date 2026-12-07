import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger'
import { Actor, AuthGuard } from '../../auth/presentation/auth.guard'
import { parse, resourceId, title } from '../../../shared/http/validation'
import { maxUpload, Upload } from '../../../shared/files'

const fileLimits = { limits: { fileSize: maxUpload, files: 1, fields: 4, fieldSize: 8192 } }
const file = { type: 'string', format: 'binary' } as const

import { mapUpdate, scale, uploadedDimensions } from './maps.dto'
import { MapsService } from '../application/maps.service'

@ApiTags('Mapas')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('maps')
export class MapsController {
  constructor(private readonly board: MapsService) {}

  @Get()
  list(@Actor() actor: string) { return this.board.listMaps(actor) }

  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['name', 'image'], properties: { name: { type: 'string' }, image: file, feetPerPixel: { type: 'number' }, widthFeet: { type: 'number' }, heightFeet: { type: 'number' } } } })
  @UseInterceptors(FileInterceptor('image', fileLimits))
  create(@Actor() actor: string, @Body('name') name: unknown, @Body('feetPerPixel') rawScale: unknown,
    @Body('widthFeet') widthFeet: unknown, @Body('heightFeet') heightFeet: unknown, @UploadedFile() image?: Upload) {
    const dimensions = widthFeet === undefined && heightFeet === undefined
      ? undefined : parse(uploadedDimensions, { widthFeet, heightFeet })
    const feetPerPixel = rawScale === undefined ? undefined : parse(scale, Number(rawScale))
    return this.board.createMap(actor, parse(title, name), image, feetPerPixel, dimensions)
  }

  @Patch(':id')
  @ApiBody({ schema: { type: 'object', properties: { name: { type: 'string' }, feetPerPixel: { type: 'number' }, grid: { type: 'object', nullable: true }, dimensions: { type: 'object', properties: { widthFeet: { type: 'number' }, heightFeet: { type: 'number' } } } } } })
  update(@Actor() actor: string, @Param('id') id: string, @Body() body: unknown) {
    return this.board.changeMap(actor, parse(resourceId, id), parse(mapUpdate, body))
  }

  @Put(':id/image')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['image'], properties: { image: file } } })
  @UseInterceptors(FileInterceptor('image', fileLimits))
  replace(@Actor() actor: string, @Param('id') id: string, @UploadedFile() image?: Upload) {
    if (!image) throw new BadRequestException('Seleccioná una imagen.')
    return this.board.changeMap(actor, parse(resourceId, id), {}, image)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Actor() actor: string, @Param('id') id: string) { return this.board.removeMap(actor, parse(resourceId, id)) }
}

