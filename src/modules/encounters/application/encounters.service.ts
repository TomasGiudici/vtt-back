import { ApplicationError } from '../../../shared/application-error'
import type { AssetStorage } from '../../../shared/ports/asset-storage'
import type { Upload } from '../../../shared/files'
import type { PersonalCampaigns } from '../../campaigns/personal-campaigns'
import { linkedTokenStats } from '../domain/encounter'
import type { EncounterInput, TokenInput } from '../domain/encounter'
import type { EncounterRepository, EncounterTransaction } from './encounter-repository'

export class EncountersService {
  constructor(private readonly encounters: EncounterRepository, private readonly campaigns: PersonalCampaigns, private readonly storage: AssetStorage) {}

  listEncounters(ownerId: string) { return this.encounters.list(ownerId) }

  async getEncounter(ownerId: string, id: string) {
    const encounter = await this.encounters.get(ownerId, id)
    if (!encounter) throw new ApplicationError('not-found', 'Combate no encontrado.')
    return {
      ...encounter,
      tokens: encounter.tokens.map(({ character, ...token }) =>
        character ? { ...token, ...linkedTokenStats(token, character) } : token),
    }
  }

  async uploadTokenImage(ownerId: string, file?: Upload) {
    const image = await this.storage.upload(ownerId, 'PORTRAIT', file)
    return { id: image.id }
  }

  private async persistTokens(tx: EncounterTransaction, ownerId: string, encounterId: string, tokens: TokenInput[]) {
    const characterIds = [...new Set(tokens.flatMap((token) => token.characterId ? [token.characterId] : []))]
    const imageIds = [...new Set(tokens.flatMap((token) => token.imageId ? [token.imageId] : []))]
    const [characters, images] = await Promise.all([
      tx.linkedCharacters(ownerId, characterIds),
      tx.ownedPortraitCount(ownerId, imageIds),
    ])
    if (characters.length !== characterIds.length || images !== imageIds.length) {
      throw new ApplicationError('not-found', 'Una ficha o imagen ya no está disponible.')
    }
    const byId = new Map(characters.map((character) => [character.id, character]))
    await tx.replaceTokens(encounterId, tokens.map((token) => {
      const character = token.characterId ? byId.get(token.characterId) : undefined
      if (!character) return token
      const { name, imageId, speed } = linkedTokenStats(token, character)
      return { ...token, name, imageId, speed }
    }))
  }

  private async checkMap(tx: EncounterTransaction, campaignId: string, mapId: string | null) {
    if (mapId && !await tx.hasMap(campaignId, mapId)) throw new ApplicationError('not-found', 'Mapa no encontrado.')
  }

  async createEncounter(ownerId: string, input: EncounterInput) {
    const campaign = await this.campaigns.personal(ownerId)
    const { tokens, ...details } = input
    const id = await this.encounters.transaction(async (tx) => {
      await this.checkMap(tx, campaign.id, details.mapId)
      const encounter = await tx.create(campaign.id, details)
      await this.persistTokens(tx, ownerId, encounter.id, tokens)
      return encounter.id
    })
    return this.getEncounter(ownerId, id)
  }

  async saveEncounter(ownerId: string, id: string, input: EncounterInput, revision: number) {
    const { tokens, ...details } = input
    return this.encounters.transaction(async (tx) => {
      const previous = await tx.find(ownerId, id)
      if (!previous) throw new ApplicationError('not-found', 'Combate no encontrado.')
      await this.checkMap(tx, previous.campaignId, details.mapId)
      if (!await tx.update(id, revision, details)) throw new ApplicationError('conflict', 'El combate cambió en otra pestaña.')
      await this.persistTokens(tx, ownerId, id, tokens)
      if (details.mapId && details.mapId === previous.mapId &&
          (details.feetPerPixel !== previous.feetPerPixel || JSON.stringify(details.grid) !== JSON.stringify(previous.grid))) {
        await tx.updateMapScale(details.mapId, details.feetPerPixel, details.grid)
      }
      return { revision: revision + 1 }
    })
  }

  async removeEncounter(ownerId: string, id: string) {
    if (!await this.encounters.remove(ownerId, id)) throw new ApplicationError('not-found', 'Combate no encontrado.')
  }
}
