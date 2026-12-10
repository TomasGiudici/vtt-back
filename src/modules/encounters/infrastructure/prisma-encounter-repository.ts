import { ApplicationError } from '../../../shared/application-error'
import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../../infrastructure/persistence/prisma'
import type { PdfValue } from '../../character-sheets/domain/fields'
import type { Grid } from '../../maps/domain/grid'
import type { EncounterDetails, EncounterRepository, EncounterTransaction } from '../application/encounter-repository'
import type { TokenInput } from '../domain/encounter'

const sheetStats = { select: { values: true } } as const
const characterProjection = { id: true, ownerId: true, name: true, imageId: true, sheet: sheetStats } as const
const members = { select: { userId: true, role: true } } as const
const tokens = { orderBy: { sortOrder: 'asc' }, include: { character: { select: characterProjection } } } as const
const tokenInput = {
  id: true, name: true, faction: true, characterId: true, imageId: true, bundledIcon: true,
  x: true, y: true, sizePx: true, speed: true, movementSpent: true,
  character: { select: characterProjection },
} as const

function linkedCharacter({ id, ownerId, name, imageId, sheet }: { id: string; ownerId: string; name: string; imageId: string; sheet: { values: Prisma.JsonValue } | null }) {
  return { id, ownerId, name, imageId, values: (sheet?.values ?? {}) as Record<string, PdfValue> }
}

function withLinkedCharacters<T extends { tokens: { character: Parameters<typeof linkedCharacter>[0] | null }[] }>(encounter: T | null) {
  return encounter && {
    ...encounter,
    tokens: encounter.tokens.map(({ character, ...token }: T['tokens'][number]) => ({ ...token, character: character && linkedCharacter(character) })),
  }
}

class PrismaEncounterTransaction implements EncounterTransaction {
  constructor(private readonly tx: Prisma.TransactionClient) {}

  async hasMap(actorId: string, mapId: string) {
    return !!await this.tx.map.findFirst({ where: { id: mapId, campaign: { ownerId: actorId } }, select: { id: true } })
  }

  async find(ownerId: string, id: string) {
    return withLinkedCharacters(await this.tx.encounter.findFirst({
      where: { id, members: { some: { userId: ownerId } } },
      include: { map: true, tokens: { orderBy: tokens.orderBy, select: tokenInput }, members },
    }))
  }

  async create(campaignId: string, data: EncounterDetails, dm: string, players: string[]) {
    if (players.length) {
      const rows = await this.tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM auth.users WHERE deleted_at IS NULL AND id IN (${Prisma.join(players.map(id => Prisma.sql`${id}::uuid`))})`
      if (rows.length !== players.length) throw new ApplicationError('invalid', 'Un jugador seleccionado ya no está registrado.')
      await this.tx.user.createMany({ data: rows.map(({ id }) => ({ id })), skipDuplicates: true })
    }
    const members = { createMany: { data: [
      { userId: dm, role: 'DM' as const },
      ...players.map(userId => ({ userId, role: 'PLAYER' as const })),
    ] } }
    return this.tx.encounter.create({ data: { ...data, grid: data.grid ? { ...data.grid } : Prisma.DbNull, campaignId, members } })
  }

  async update(id: string, revision: number, data: EncounterDetails) {
    const changed = await this.tx.encounter.updateMany({
      where: { id, revision },
      data: { ...data, grid: data.grid ? { ...data.grid } : Prisma.DbNull, revision: { increment: 1 } },
    })
    return changed.count > 0
  }

  async linkedCharacters(ownerId: string, ids: string[], encounterId: string) {
    const rows = await this.tx.character.findMany({ where: { id: { in: ids }, OR: [{ ownerId }, { tokens: { some: { encounterId } } }] }, select: characterProjection })
    return rows.map(linkedCharacter)
  }

  ownedPortraitCount(ownerId: string, ids: string[], encounterId: string) {
    return this.tx.storedAsset.count({ where: { id: { in: ids }, OR: [
      { ownerId }, { tokens: { some: { encounterId } } }, { character: { some: { tokens: { some: { encounterId } } } } },
    ], kind: 'PORTRAIT', ready: true } })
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

  async updateMapGrid(id: string, grid: Grid | null, actorId: string) {
    await this.tx.map.updateMany({ where: { id, campaign: { ownerId: actorId } }, data: { grid: grid ? { ...grid } : Prisma.DbNull } })
  }
}

@Injectable()
export class PrismaEncounterRepository implements EncounterRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(ownerId: string) {
    const encounters = await this.prisma.encounter.findMany({
      where: { members: { some: { userId: ownerId } } },
      select: { id: true, name: true, updatedAt: true, mapId: true, members: { where: { userId: ownerId }, select: { role: true } } },
      orderBy: { updatedAt: 'desc' },
    })
    return encounters.map(({ members, ...encounter }) => ({ ...encounter, isDm: members.some(member => member.role === 'DM') }))
  }

  footprints(ownerId: string, id: string) {
    return this.prisma.encounter.findFirst({
      where: { id, members: { some: { userId: ownerId } } },
      select: { feetPerPixel: true, members, tokens: { select: { id: true, x: true, y: true, sizePx: true, faction: true, character: { select: { ownerId: true } } } } },
    })
  }

  async get(ownerId: string, id: string) {
    return withLinkedCharacters(await this.prisma.encounter.findFirst({
      where: { id, members: { some: { userId: ownerId } } },
      include: { members, map: true, tokens },
    }))
  }

  async remove(ownerId: string, id: string) {
    return (await this.prisma.encounter.deleteMany({ where: { id, members: { some: { userId: ownerId, role: 'DM' } } } })).count > 0
  }

  transaction<T>(run: (tx: EncounterTransaction) => Promise<T>) {
    return this.prisma.$transaction((tx) => run(new PrismaEncounterTransaction(tx)))
  }
}
