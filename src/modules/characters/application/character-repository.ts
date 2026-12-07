import type { PdfFieldInfo, PdfValue } from '../../character-sheets/domain/fields'

export interface SheetContent {
  pdfId: string
  fields: PdfFieldInfo[]
  values: Record<string, PdfValue>
}

export interface CharacterSheet extends SheetContent {
  characterId: string
  revision: number
  createdAt: Date
  updatedAt: Date
}

export interface CharacterRecord {
  id: string
  name: string
  imageId: string
  sheet: CharacterSheet | null
}

export interface CharacterRepository {
  find(ownerId: string, id: string): Promise<CharacterRecord | null>
  list(ownerId: string): Promise<CharacterRecord[]>
  create(ownerId: string, name: string, imageId: string, sheet: SheetContent): Promise<CharacterRecord>
  update(ownerId: string, id: string, name: string, imageId?: string): Promise<CharacterRecord>
  remove(ownerId: string, id: string): Promise<boolean>
  updateSheet(characterId: string, revision: number, patch: Partial<SheetContent>): Promise<boolean>
}
