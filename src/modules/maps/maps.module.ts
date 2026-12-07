import { Module } from '@nestjs/common'
import { StorageService } from '../../infrastructure/storage/storage'
import { CampaignsModule, CampaignsService } from '../campaigns/campaigns.module'
import { MapsService } from './application/maps.service'
import { PrismaMapRepository } from './infrastructure/prisma-map-repository'
import { MapsController } from './presentation/maps.controller'

@Module({
  imports: [CampaignsModule],
  controllers: [MapsController],
  providers: [PrismaMapRepository, {
    provide: MapsService,
    inject: [PrismaMapRepository, CampaignsService, StorageService],
    useFactory: (maps: PrismaMapRepository, campaigns: CampaignsService, storage: StorageService) => new MapsService(maps, campaigns, storage),
  }],
})
export class MapsModule {}
