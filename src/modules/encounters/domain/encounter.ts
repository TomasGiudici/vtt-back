import type { Grid } from '../../maps/domain/grid'
import { characterStats } from '../../character-sheets/domain/fields'
import type { PdfValue } from '../../character-sheets/domain/fields'

export interface TokenInput {
  id: string
  name: string
  characterId: string | null
  imageId: string | null
  bundledIcon: string | null
  faction: 'player' | 'ally' | 'enemy'
  speed: number
  sizePx: number
  x: number
  y: number
  movementSpent: number
}

export interface EncounterInput {
  name: string
  mapId: string | null
  feetPerPixel: number
  grid: Grid | null
  tokens: TokenInput[]
}

export interface LinkedCharacter {
  id: string
  name: string
  imageId: string
  values: Record<string, PdfValue>
}

export function linkedTokenStats(token: TokenInput, character: LinkedCharacter) {
  const stats = characterStats(character.values)
  return { name: character.name, imageId: character.imageId, speed: stats.speed ?? token.speed, stats }
}
