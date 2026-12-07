import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../../infrastructure/persistence/prisma'
import type { PdfValue } from '../../character-sheets/domain/fields'
import type { Grid } from '../../maps/domain/grid'
import type { EncounterDetails, EncounterRepository, EncounterTransaction } from '../application/encounter-repository'
import type { TokenInput } from '../domain/encounter'

const sheetStats = { select: { values: true } } as const
const characterProjection = { id: true, name: true, imageId: true, sheet: sheetStats } as const

function linkedCharacter({ id, name, imageId, sheet }: { id: string; name: string; imageId: string; sheet: { values: Prisma.JsonValue } | null }) {
  return { id, name, imageId, values: (sheet?.values ?? {}) as Record<string, PdfValue> }
}

class PrismaEncounterTransaction implements EncounterTransaction {
  constructor(private readonly tx: Prisma.TransactionClient) {}

  async hasMap(campaignId: string, mapId: string) {
    return !!await this.tx.map.findFirst({ where: { id: mapId, campaignId }, select: { id: true } })
  }

  find(ownerId: string, id: string) {
    return this.tx.encounter.findFirst({ where: { id, campaign: { ownerId } } })
  }

  create(campaignId: string, data: EncounterDetails) {
    return this.tx.encounter.create({ data: { ...data, grid: data.grid ? { ...data.grid } : Prisma.DbNull, campaignId } })
  }

  async update(id: string, revision: number, data: EncounterDetails) {
    const changed = await this.tx.encounter.updateMany({
      where: { id, revision },
      data: { ...data, grid: data.grid ? { ...data.grid } : Prisma.DbNull, revision: { increment: 1 } },
    })
    return changed.count > 0
  }

  async linkedCharacters(ownerId: string, ids: string[]) {
    const rows = await this.tx.character.findMany({ where: { id: { in: ids }, ownerId }, select: characterProjection })
    return rows.map(linkedCharacter)
  }

  ownedPortraitCount(ownerId: string, ids: string[]) {
    return this.tx.storedAsset.count({ where: { id: { in: ids }, ownerId, kind: 'PORTRAIT', ready: true } })
  }

  async replaceTokens(encounterId: string, tokens: TokenInput[]) {
    const existing = await this.tx.token.findMany({ where: { encounterId }, select: { id: true, createdAt: true } })
    const createdAt = new Map(existing.map((token) => [token.id, token.createdAt]))
    await this.tx.token.deleteMany({ where: { encounterId } })
    if (!tokens.length) return
    await this.tx.token.createMany({ data: tokens.map((token, sortOrder) => ({
      ...token, encounterId, sortOrder, createdAt: createdAt.get(token.id),
    })) })
  }

  async updateMapScale(id: string, feetPerPixel: number, grid: Grid | null) {
    await this.tx.map.update({ where: { id }, data: { feetPerPixel, grid: grid ? { ...grid } : Prisma.DbNull } })
  }
}

@Injectable()
export class PrismaEncounterRepository implements EncounterRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(ownerId: string) {
    return this.prisma.encounter.findMany({
      where: { campaign: { ownerId } }, select: { id: true, name: true, updatedAt: true, mapId: true }, orderBy: { updatedAt: 'desc' },
    })
  }

  async get(ownerId: string, id: string) {
    const encounter = await this.prisma.encounter.findFirst({
      where: { id, campaign: { ownerId } },
      include: { map: true, tokens: { orderBy: { sortOrder: 'asc' }, include: { character: { select: characterProjection } } } },
    })
    return encounter && {
      ...encounter,
      tokens: encounter.tokens.map(({ character, ...token }) => ({ ...token, character: character && linkedCharacter(character) })),
    }
  }

  async remove(ownerId: string, id: string) {
    return (await this.prisma.encounter.deleteMany({ where: { id, campaign: { ownerId } } })).count > 0
  }

  transaction<T>(run: (tx: EncounterTransaction) => Promise<T>) {
    return this.prisma.$transaction((tx) => run(new PrismaEncounterTransaction(tx)))
  }
}
