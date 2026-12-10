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

type Footprint = Pick<TokenInput, 'id' | 'x' | 'y' | 'sizePx'>
type Position = Pick<TokenInput, 'id' | 'x' | 'y'>

const standardDiameterFeet = 5
export const previewFeetPerPixel = 0.05

export type TokenControl = { id: string; faction: TokenInput['faction']; ownerId: string | null }

export function canControlToken(token: TokenControl, actorId: string, isDm: boolean): boolean {
  return isDm || (token.faction === 'player' && token.ownerId === actorId)
}

export function validMovement(before: TokenInput, after: TokenInput, ratio: number, scale: number, isDm: boolean): boolean {
  const x = before.x * ratio
  const y = before.y * ratio
  const cost = Math.hypot(after.x - x, after.y - y) * scale
  const rounding = 8 * Number.EPSILON * Math.max(1, Math.abs(x), Math.abs(y)) * scale
  if (cost <= rounding) return isDm || after.movementSpent === before.movementSpent
  if (isDm && before.faction === 'player') return after.movementSpent === before.movementSpent
  const spent = Math.min(before.speed, before.movementSpent + cost)
  return cost <= Math.max(0, before.speed - before.movementSpent) + Math.max(rounding, 1e-9)
    && Math.abs(after.movementSpent - spent) <= 1e-9
}

// Older records may contain a diameter the board did not use. Apply the current
// size rule at the boundary, then use each token's diameter in board geometry.
export function standardizeTokenSizes<T extends Footprint>(tokens: readonly T[], feetPerPixel: number): T[] {
  const sizePx = standardDiameterFeet / feetPerPixel
  return tokens.map(token => ({ ...token, sizePx }))
}

function overlap(a: Footprint, b: Footprint): boolean {
  const radii = (a.sizePx + b.sizePx) / 2
  const tolerance = Math.min(radii * 1e-7, 8 * Number.EPSILON *
    Math.max(radii, Math.abs(a.x), Math.abs(a.y), Math.abs(b.x), Math.abs(b.y)))
  return radii - Math.hypot(a.x - b.x, a.y - b.y) > tolerance
}

export function hasNewOverlap(tokens: readonly Footprint[], previous: readonly Position[], previousScale: number, scale: number): boolean {
  const originals = new Map(previous.map(token => [token.id, token]))
  const ratio = previousScale / scale
  const sameCoordinate = (a: number, b: number) => Math.abs(a - b) <= 8 * Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b))
  const moved = tokens.map(token => {
    const original = originals.get(token.id)
    return !original || !sameCoordinate(token.x, original.x * ratio) || !sameCoordinate(token.y, original.y * ratio)
  })
  for (let i = 0; i < tokens.length; i++) {
    for (let j = i + 1; j < tokens.length; j++) {
      if ((moved[i] || moved[j]) && overlap(tokens[i], tokens[j])) return true
    }
  }
  return false
}

export function canPreviewDrop(tokens: readonly Footprint[], feetPerPixel: number, destination: Position): boolean {
  const token = tokens.find(candidate => candidate.id === destination.id)
  if (!token) return false
  const ratio = previewFeetPerPixel / feetPerPixel
  const candidate = { ...token, x: destination.x * ratio, y: destination.y * ratio }
  return !tokens.some(other => other.id !== token.id && overlap(candidate, other))
}

export interface LinkedCharacter {
  id: string
  ownerId: string
  name: string
  imageId: string
  values: Record<string, PdfValue>
}

export function linkedTokenStats(token: TokenInput, character: LinkedCharacter) {
  const stats = characterStats(character.values)
  return { name: character.name, imageId: character.imageId, speed: stats.speed ?? token.speed, stats }
}
