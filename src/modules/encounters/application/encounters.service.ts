import { ApplicationError } from '../../../shared/application-error'
import type { AssetStorage } from '../../../shared/ports/asset-storage'
import type { Upload } from '../../../shared/files'
import type { PersonalCampaigns } from '../../campaigns/personal-campaigns'
import { canControlToken, canPreviewDrop, hasNewOverlap, linkedTokenStats, previewFeetPerPixel, standardizeTokenSizes, validMovement } from '../domain/encounter'
import type { EncounterInput, TokenInput } from '../domain/encounter'
import type { EncounterRepository, EncounterToken, EncounterTransaction } from './encounter-repository'

function publicToken({ character, ...token }: EncounterToken) {
  return { ...token, ...(character && linkedTokenStats(token, character)), ownerId: character?.ownerId ?? null }
}

function forbiddenMovement() {
  return new ApplicationError('forbidden', 'Solo podés mover la ficha de tu personaje.')
}

export class EncountersService {
  constructor(private readonly encounters: EncounterRepository, private readonly campaigns: PersonalCampaigns, private readonly storage: AssetStorage) {}

  listEncounters(ownerId: string) { return this.encounters.list(ownerId) }

  async getEncounter(ownerId: string, id: string) {
    const encounter = await this.encounters.get(ownerId, id)
    if (!encounter) throw new ApplicationError('not-found', 'Combate no encontrado.')
    return {
      ...encounter,
      tokens: standardizeTokenSizes(encounter.tokens, encounter.feetPerPixel).map(publicToken),
    }
  }

  async canDrop(ownerId: string, id: string, destination: Pick<TokenInput, 'id' | 'x' | 'y'>) {
    const encounter = await this.encounters.footprints(ownerId, id)
    const token = encounter?.tokens.find(candidate => candidate.id === destination.id)
    const member = encounter?.members.find(candidate => candidate.userId === ownerId)
    return !!encounter && !!token && !!member &&
      canControlToken({ ...token, ownerId: token.character?.ownerId ?? null }, ownerId, member.role === 'DM') &&
      canPreviewDrop(standardizeTokenSizes(encounter.tokens, encounter.feetPerPixel), encounter.feetPerPixel, destination)
  }

  async uploadTokenImage(ownerId: string, file?: Upload) {
    const image = await this.storage.upload(ownerId, 'PORTRAIT', file)
    return { id: image.id }
  }

  private async persistTokens(tx: EncounterTransaction, ownerId: string, encounterId: string, tokens: TokenInput[], playerAdditions: TokenInput[] = []) {
    const characterIds = [...new Set(tokens.flatMap((token) => token.characterId ? [token.characterId] : []))]
    const imageIds = [...new Set(tokens.flatMap((token) => token.imageId ? [token.imageId] : []))]
    const [characters, images] = await Promise.all([
      tx.linkedCharacters(ownerId, characterIds, encounterId),
      tx.ownedPortraitCount(ownerId, imageIds, encounterId),
    ])
    if (characters.length !== characterIds.length || images !== imageIds.length) {
      throw new ApplicationError('not-found', 'Una ficha o imagen ya no está disponible.')
    }
    const byId = new Map(characters.map((character) => [character.id, character]))
    for (const token of playerAdditions) {
      if (!token.characterId || byId.get(token.characterId)?.ownerId !== ownerId || token.faction !== 'player' ||
          token.movementSpent !== 0 || tokens.some(other => other.id !== token.id && other.characterId === token.characterId)) {
        throw forbiddenMovement()
      }
    }
    const savedTokens = tokens.map((token) => {
      const character = token.characterId ? byId.get(token.characterId) : undefined
      if (!character) return token
      const { name, imageId, speed } = linkedTokenStats(token, character)
      return { ...token, name, imageId, speed }
    })
    await tx.replaceTokens(encounterId, savedTokens)
    return savedTokens.map(token => ({ ...token, ownerId: token.characterId ? byId.get(token.characterId)?.ownerId ?? null : null }))
  }

  private async checkMap(tx: EncounterTransaction, actorId: string, mapId: string | null) {
    if (mapId && !await tx.hasMap(actorId, mapId)) throw new ApplicationError('not-found', 'Mapa no encontrado.')
  }

  async createEncounter(ownerId: string, input: EncounterInput, playerIds: string[] = []) {
    const campaign = await this.campaigns.personal(ownerId)
    const { tokens, ...details } = input
    const id = await this.encounters.transaction(async (tx) => {
      await this.checkMap(tx, ownerId, details.mapId)
      const encounter = await tx.create(campaign.id, details, ownerId, [...new Set(playerIds)].filter(id => id !== ownerId))
      await this.persistTokens(tx, ownerId, encounter.id, standardizeTokenSizes(tokens, details.feetPerPixel))
      return encounter.id
    })
    return this.getEncounter(ownerId, id)
  }

  async saveEncounter(ownerId: string, id: string, input: EncounterInput, revision: number) {
    const { tokens, ...details } = input
    return this.encounters.transaction(async (tx) => {
      const previous = await tx.find(ownerId, id)
      if (!previous) throw new ApplicationError('not-found', 'Combate no encontrado.')
      if (previous.revision !== revision) throw new ApplicationError('conflict', 'El combate cambió en otra pestaña.')
      const isDm = previous.members.some(member => member.userId === ownerId && member.role === 'DM')
      const originals = new Map(previous.tokens.map(({ character, ...token }) => [
        token.id, { token, character },
      ]))
      const ratio = previous.feetPerPixel / details.feetPerPixel
      const playerAdditions: TokenInput[] = []
      if (!isDm) {
        if (details.mapId !== previous.mapId || details.name !== previous.name ||
            (details.feetPerPixel !== previous.feetPerPixel && details.feetPerPixel !== previewFeetPerPixel) ||
            previous.tokens.some(token => !tokens.some(candidate => candidate.id === token.id))) {
          throw forbiddenMovement()
        }
        const grid = previous.grid as typeof details.grid
        details.grid = grid && { ...grid, sizePx: Math.min(600, Math.max(8, grid.sizePx * ratio)) }
      }
      const nextTokens = tokens.map(next => {
        const original = originals.get(next.id)
        if (!original) {
          if (!isDm) playerAdditions.push(next)
          return next
        }
        const { token, character } = original
        const ownerIdOfToken = character?.ownerId ?? null
        const moved = next.x !== token.x * ratio || next.y !== token.y * ratio
        if (moved && !canControlToken({ ...token, ownerId: ownerIdOfToken }, ownerId, isDm)) throw forbiddenMovement()
        const speed = character ? linkedTokenStats(token, character).speed : token.speed
        if (!validMovement({ ...token, speed }, next, ratio, details.feetPerPixel, isDm)) {
          throw new ApplicationError('invalid', 'El desplazamiento no coincide con el movimiento disponible.')
        }
        return isDm ? next : { ...token, x: next.x, y: next.y, movementSpent: next.movementSpent }
      })
      const sizedTokens = standardizeTokenSizes(nextTokens, details.feetPerPixel)
      if (hasNewOverlap(sizedTokens, previous.tokens, previous.feetPerPixel, details.feetPerPixel)) {
        throw new ApplicationError('invalid', 'Esa posición está ocupada por otra ficha.')
      }
      if (previous.mapId !== details.mapId) await this.checkMap(tx, ownerId, details.mapId)
      if (!await tx.update(id, revision, details)) throw new ApplicationError('conflict', 'El combate cambió en otra pestaña.')
      const savedTokens = await this.persistTokens(tx, ownerId, id, sizedTokens, playerAdditions)
      if (isDm && details.mapId && details.mapId === previous.mapId &&
          JSON.stringify(details.grid) !== JSON.stringify(previous.grid)) {
        const grid = details.grid && previous.map ? {
          ...details.grid,
          sizePx: details.grid.sizePx * (details.feetPerPixel / previous.map.feetPerPixel),
        } : details.grid
        await tx.updateMapGrid(details.mapId, grid, ownerId)
      }
      const nextRevision = revision + 1
      const board = details.mapId === previous.mapId ? {
        ...details,
        id,
        revision: nextRevision,
        members: previous.members,
        updatedAt: new Date().toISOString(),
        tokens: savedTokens,
        map: previous.map,
      } : undefined
      return { revision: nextRevision, board, tokens: savedTokens }
    })
  }

  async removeEncounter(ownerId: string, id: string) {
    if (!await this.encounters.remove(ownerId, id)) throw new ApplicationError('not-found', 'Combate no encontrado.')
  }
}
