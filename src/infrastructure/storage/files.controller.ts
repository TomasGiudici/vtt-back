import { Controller, Get, Header, Module, Param, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Actor, AuthGuard } from '../../modules/auth/presentation/auth.guard'
import { parse, resourceId } from '../../shared/http/validation'
import { StorageService } from './storage'

@ApiTags('Archivos')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('files')
class FilesController {
  constructor(private readonly storage: StorageService) {}
  @Get('usage')
  usage(@Actor() userId: string) { return this.storage.usage(userId) }

  @Get(':id/url')
  @Header('Cache-Control', 'no-store')
  link(@Actor() userId: string, @Param('id') id: string) {
    return this.storage.sign(userId, parse(resourceId, id))
  }
}

@Module({ controllers: [FilesController] })
export class FilesModule {}
