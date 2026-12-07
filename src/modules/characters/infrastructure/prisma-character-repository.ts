import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../../infrastructure/persistence/prisma'
import type { CharacterRecord, CharacterRepository, CharacterSheet, SheetContent } from '../application/character-repository'

const include = { sheet: true } satisfies Prisma.CharacterInclude

function record(row: Prisma.CharacterGetPayload<{ include: typeof include }>): CharacterRecord {
  return { ...row, sheet: row.sheet ? {
    ...row.sheet,
    fields: row.sheet.fields as unknown as CharacterSheet['fields'],
    values: row.sheet.values as CharacterSheet['values'],
  } : null }
}

@Injectable()
export class PrismaCharacterRepository implements CharacterRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(ownerId: string, id: string) {
    const row = await this.prisma.character.findFirst({ where: { id, ownerId }, include })
    return row ? record(row) : null
  }

  async list(ownerId: string) {
    const rows = await this.prisma.character.findMany({ where: { ownerId }, include, orderBy: { createdAt: 'asc' } })
    return rows.map(record)
  }

  async create(ownerId: string, name: string, imageId: string, sheet: SheetContent) {
    return record(await this.prisma.character.create({
      data: { ownerId, name, imageId, sheet: { create: { ...sheet, fields: JSON.parse(JSON.stringify(sheet.fields)) } } },
      include,
    }))
  }

  async update(ownerId: string, id: string, name: string, imageId?: string) {
    return record(await this.prisma.character.update({ where: { id, ownerId }, data: { name, imageId }, include }))
  }

  async remove(ownerId: string, id: string) {
    return (await this.prisma.character.deleteMany({ where: { id, ownerId } })).count > 0
  }

  async updateSheet(characterId: string, revision: number, patch: Partial<SheetContent>) {
    const { fields, ...values } = patch
    const result = await this.prisma.characterSheet.updateMany({
      where: { characterId, revision },
      data: { ...values, ...(fields && { fields: JSON.parse(JSON.stringify(fields)) }), revision: { increment: 1 } },
    })
    return result.count > 0
  }
}
