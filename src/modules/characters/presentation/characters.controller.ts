import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Put, StreamableFile, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common'
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { Actor, AuthGuard } from '../../auth/presentation/auth.guard'
import { parse, resourceId, title } from '../../../shared/http/validation'
import { maxUpload, Upload } from '../../../shared/files'
import { CharactersService } from '../application/characters.service'

const filename = (name: string) => name.replace(/[^\p{L}\p{N}_ -]/gu, '_')
const uploadLimits = { limits: { fileSize: maxUpload, files: 2, fields: 2, fieldSize: 8192 } }
const binary = { type: 'string', format: 'binary' } as const
const sheetEdits = z.record(z.string().max(1024), z.union([z.string().max(20000), z.boolean(), z.array(z.string().max(1024)).max(250)]))
const templateEdits = z.string().transform((value, context) => {
  try { return JSON.parse(value) as unknown } catch {
    context.addIssue({ code: 'custom', message: 'La ficha no es válida.' })
    return z.NEVER
  }
}).pipe(sheetEdits).optional()
const sheetUpdate = z.object({
  revision: z.number().int().nonnegative(),
  edits: sheetEdits,
})

@ApiTags('Personajes y fichas')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('characters')
export class CharactersController {
  constructor(private readonly characters: CharactersService) {}

  @Get()
  list(@Actor() actor: string) { return this.characters.list(actor) }

  @Get('sheet-template')
  async template() {
    const { parsed: { fields, values } } = await this.characters.getTemplate()
    return { fields, values }
  }

  @Get('sheet-template/pdf')
  async templatePdf() {
    const { file } = await this.characters.getTemplate()
    return new StreamableFile(file.buffer, { type: 'application/pdf' })
  }

  @Get(':id')
  get(@Actor() actor: string, @Param('id') id: string) { return this.characters.get(actor, parse(resourceId, id)) }

  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['image'], properties: { image: binary, pdf: binary, templateEdits: { type: 'string' } } } })
  @UseInterceptors(FileFieldsInterceptor([{ name: 'image', maxCount: 1 }, { name: 'pdf', maxCount: 1 }],
    { limits: { ...uploadLimits.limits, fieldSize: 2_000_000 } }))
  create(@Actor() actor: string, @Body('templateEdits') edits: unknown, @UploadedFiles() files?: { image?: Upload[]; pdf?: Upload[] }) {
    return this.characters.create(actor, files?.image?.[0], files?.pdf?.[0], parse(templateEdits, edits))
  }

  @Patch(':id')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { name: { type: 'string' }, image: binary } } })
  @UseInterceptors(FileInterceptor('image', uploadLimits))
  update(@Actor() actor: string, @Param('id') id: string, @Body('name') name: unknown, @UploadedFile() image?: Upload) {
    return this.characters.update(actor, parse(resourceId, id), parse(title, name), image)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Actor() actor: string, @Param('id') id: string) { return this.characters.remove(actor, parse(resourceId, id)) }

  @Get(':id/sheet')
  sheet(@Actor() actor: string, @Param('id') id: string) { return this.characters.getSheet(actor, parse(resourceId, id)) }

  @Put(':id/sheet')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['pdf'], properties: { pdf: binary } } })
  @UseInterceptors(FileInterceptor('pdf', uploadLimits))
  replace(@Actor() actor: string, @Param('id') id: string, @UploadedFile() pdf?: Upload) {
    return this.characters.replaceSheet(actor, parse(resourceId, id), pdf)
  }

  @Patch(':id/sheet')
  @ApiOperation({ summary: 'Guardar campos editados sobre una revisión conocida' })
  @ApiBody({ schema: { type: 'object', required: ['revision', 'edits'], properties: { revision: { type: 'integer' }, edits: { type: 'object', additionalProperties: true } } } })
  save(@Actor() actor: string, @Param('id') id: string, @Body() body: unknown) {
    const { revision, edits } = parse(sheetUpdate, body)
    return this.characters.saveSheet(actor, parse(resourceId, id), revision, edits)
  }

  @Get(':id/sheet/export')
  @Header('Cache-Control', 'no-store')
  async export(@Actor() actor: string, @Param('id') id: string) {
    const { bytes, name } = await this.characters.exportSheet(actor, parse(resourceId, id))
    return new StreamableFile(Buffer.from(bytes), {
      type: 'application/pdf',
      disposition: "attachment; filename*=UTF-8''" + encodeURIComponent(filename(name) + '.pdf'),
    })
  }
}
