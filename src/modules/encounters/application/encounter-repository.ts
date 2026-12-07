import type { Grid } from '../../maps/domain/grid'
import type { MapRecord } from '../../maps/application/map-repository'
import type { EncounterInput, LinkedCharacter, TokenInput } from '../domain/encounter'

export type EncounterDetails = Omit<EncounterInput, 'tokens'>
type SavedEncounter = Omit<EncounterDetails, 'grid'> & {
  id: string; campaignId: string; grid: unknown; revision: number; createdAt: Date; updatedAt: Date
}
type TokenRecord = TokenInput & { encounterId: string; sortOrder: number; createdAt: Date; updatedAt: Date }

export interface EncounterTransaction {
  hasMap(campaignId: string, mapId: string): Promise<boolean>
  find(ownerId: string, id: string): Promise<SavedEncounter | null>
  create(campaignId: string, details: EncounterDetails): Promise<{ id: string }>
  update(id: string, revision: number, details: EncounterDetails): Promise<boolean>
  linkedCharacters(ownerId: string, ids: string[]): Promise<LinkedCharacter[]>
  ownedPortraitCount(ownerId: string, ids: string[]): Promise<number>
  replaceTokens(encounterId: string, tokens: TokenInput[]): Promise<void>
  updateMapScale(id: string, feetPerPixel: number, grid: Grid | null): Promise<void>
}

export interface EncounterRepository {
  list(ownerId: string): Promise<Pick<SavedEncounter, 'id' | 'name' | 'updatedAt' | 'mapId'>[]>
  get(ownerId: string, id: string): Promise<(SavedEncounter & { map: MapRecord | null; tokens: (TokenRecord & { character: LinkedCharacter | null })[] }) | null>
  remove(ownerId: string, id: string): Promise<boolean>
  transaction<T>(run: (tx: EncounterTransaction) => Promise<T>): Promise<T>
}
