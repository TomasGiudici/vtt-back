import { Injectable, Module } from '@nestjs/common'
import { PrismaService } from '../../infrastructure/persistence/prisma'

import type { PersonalCampaigns } from './personal-campaigns'

@Injectable()
export class CampaignsService implements PersonalCampaigns {
  constructor(private readonly prisma: PrismaService) {}

  async personal(userId: string) {
    await this.prisma.user.upsert({ where: { id: userId }, update: {}, create: { id: userId } })
    return this.prisma.campaign.upsert({
      where: { id: userId }, update: {},
      create: { id: userId, ownerId: userId, name: 'Cielo Gris', members: { create: { userId, role: 'DM' } } },
    })
  }
}

@Module({ providers: [CampaignsService], exports: [CampaignsService] })
export class CampaignsModule {}
