import type { Grid } from '../../maps/domain/grid'
import type { MapRecord } from '../../maps/application/map-repository'
import type { EncounterInput, LinkedCharacter, TokenInput } from '../domain/encounter'

export type EncounterDetails = Omit<EncounterInput, 'tokens'>
export type EncounterMember = { userId: string; role: 'DM' | 'PLAYER' }
export type EncounterToken = TokenInput & { character: LinkedCharacter | null }
type SavedEncounter = Omit<EncounterDetails, 'grid'> & {
  id: string; campaignId: string; grid: unknown; revision: number; createdAt: Date; updatedAt: Date
}
type TokenRecord = TokenInput & { encounterId: string; sortOrder: number; createdAt: Date; updatedAt: Date }

export interface EncounterTransaction {
  hasMap(actorId: string, mapId: string): Promise<boolean>
  find(ownerId: string, id: string): Promise<(SavedEncounter & {
    map: MapRecord | null; members: EncounterMember[]; tokens: EncounterToken[]
  }) | null>
  create(campaignId: string, details: EncounterDetails, dm: string, players: string[]): Promise<{ id: string }>
  update(id: string, revision: number, details: EncounterDetails): Promise<boolean>
  linkedCharacters(ownerId: string, ids: string[], encounterId: string): Promise<LinkedCharacter[]>
  ownedPortraitCount(ownerId: string, ids: string[], encounterId: string): Promise<number>
  replaceTokens(encounterId: string, tokens: TokenInput[]): Promise<void>
  updateMapGrid(id: string, grid: Grid | null, actorId: string): Promise<void>
}

export interface EncounterRepository {
  list(ownerId: string): Promise<(Pick<SavedEncounter, 'id' | 'name' | 'updatedAt' | 'mapId'> & { isDm: boolean })[]>
  get(ownerId: string, id: string): Promise<(SavedEncounter & { map: MapRecord | null; members: EncounterMember[]; tokens: (TokenRecord & EncounterToken)[] }) | null>
  footprints(ownerId: string, id: string): Promise<{
    feetPerPixel: number; members: EncounterMember[]; tokens: (Pick<TokenInput, 'id' | 'x' | 'y' | 'sizePx' | 'faction'> & { character: { ownerId: string } | null })[]
  } | null>
  remove(ownerId: string, id: string): Promise<boolean>
  transaction<T>(run: (tx: EncounterTransaction) => Promise<T>): Promise<T>
}
