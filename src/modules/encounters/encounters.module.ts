import { Module } from '@nestjs/common'
import { StorageService } from '../../infrastructure/storage/storage'
import { CampaignsModule, CampaignsService } from '../campaigns/campaigns.module'
import { EncountersService } from './application/encounters.service'
import { PrismaEncounterRepository } from './infrastructure/prisma-encounter-repository'
import { EncountersController } from './presentation/encounters.controller'

@Module({
  imports: [CampaignsModule],
  controllers: [EncountersController],
  providers: [PrismaEncounterRepository, {
    provide: EncountersService,
    inject: [PrismaEncounterRepository, CampaignsService, StorageService],
    useFactory: (encounters: PrismaEncounterRepository, campaigns: CampaignsService, storage: StorageService) => new EncountersService(encounters, campaigns, storage),
  }],
})
export class EncountersModule {}
