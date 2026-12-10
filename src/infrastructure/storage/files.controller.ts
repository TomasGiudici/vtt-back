import { Body, Controller, Get, Header, HttpCode, Module, Param, Post, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Actor, AuthGuard } from '../../modules/auth/presentation/auth.guard'
import { parse, resourceId } from '../../shared/http/validation'
import { z } from 'zod'
import { StorageService } from './storage'

const portraitIds = z.array(resourceId).min(1).max(150)

@ApiTags('Archivos')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('files')
class FilesController {
  constructor(private readonly storage: StorageService) {}
  @Get('usage')
  usage(@Actor() userId: string) { return this.storage.usage(userId) }

  @Post('portrait-urls')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  portraitLinks(@Actor() userId: string, @Body('ids') ids: unknown) {
    return this.storage.signPortraits(userId, [...new Set(parse(portraitIds, ids))])
  }

  @Get(':id/url')
  @Header('Cache-Control', 'no-store')
  link(@Actor() userId: string, @Param('id') id: string) {
    return this.storage.sign(userId, parse(resourceId, id))
  }
}

@Module({ controllers: [FilesController] })
export class FilesModule {}
