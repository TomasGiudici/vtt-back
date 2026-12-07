import { Controller, Get, Module } from '@nestjs/common'
import { AuthModule } from './modules/auth/auth.module'
import { MapsModule } from './modules/maps/maps.module'
import { EncountersModule } from './modules/encounters/encounters.module'
import { CampaignsModule } from './modules/campaigns/campaigns.module'
import { CharactersModule } from './modules/characters/characters.module'
import { PrismaModule } from './infrastructure/persistence/prisma'
import { FilesModule } from './infrastructure/storage/files.controller'
import { StorageModule } from './infrastructure/storage/storage'
import { UsersModule } from './modules/users/users.module'

@Controller('health')
class Health {
  @Get() check() { return { status: 'ok' } }
}

@Module({
  controllers: [Health],
  imports: [PrismaModule, AuthModule, CampaignsModule, StorageModule, UsersModule, CharactersModule, FilesModule, MapsModule, EncountersModule],
})
export class AppModule {}

