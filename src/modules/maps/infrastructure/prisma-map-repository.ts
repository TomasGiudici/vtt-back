import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../../infrastructure/persistence/prisma'
import type { MapRepository } from '../application/map-repository'

@Injectable()
export class PrismaMapRepository implements MapRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(ownerId: string) {
    return this.prisma.map.findMany({ where: { campaign: { ownerId } }, orderBy: { updatedAt: 'desc' } })
  }

  find(ownerId: string, id: string) {
    return this.prisma.map.findFirst({ where: { id, campaign: { ownerId } } })
  }

  create(data: Parameters<MapRepository['create']>[0]) {
    return this.prisma.map.create({ data })
  }

  async update(ownerId: string, id: string, input: Parameters<MapRepository['update']>[2]) {
    const { grid, ...data } = input
    const result = await this.prisma.map.updateMany({
      where: { id, campaign: { ownerId } },
      data: { ...data, grid: grid === null ? Prisma.DbNull : grid && { ...grid } },
    })
    return result.count > 0
  }

  async remove(ownerId: string, id: string) {
    return (await this.prisma.map.deleteMany({ where: { id, campaign: { ownerId } } })).count > 0
  }
}
