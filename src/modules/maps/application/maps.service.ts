import { ApplicationError } from '../../../shared/application-error'
import type { AssetStorage } from '../../../shared/ports/asset-storage'
import type { Upload } from '../../../shared/files'
import type { PersonalCampaigns } from '../../campaigns/personal-campaigns'
import { boardDimensions, defaultMapScale, type MapDimensions } from '../domain/dimensions'
import type { MapRepository, MapUpdate } from './map-repository'

export class MapsService {
  constructor(private readonly maps: MapRepository, private readonly campaigns: PersonalCampaigns, private readonly storage: AssetStorage) {}

  listMaps(ownerId: string) { return this.maps.list(ownerId) }

  async createMap(ownerId: string, name: string, file?: Upload, feetPerPixel?: number, dimensions?: MapDimensions) {
    const scale = feetPerPixel ?? defaultMapScale
    const bounds = dimensions && boardDimensions(dimensions, scale)
    if (bounds) this.validateBounds(bounds)
    if (!file) {
      if (!bounds) throw new ApplicationError('invalid', 'Ingresá las medidas para crear un mapa sin imagen.')
      const campaign = await this.campaigns.personal(ownerId)
      return this.maps.create({ name, campaignId: campaign.id, imageId: null, ...bounds, feetPerPixel: scale })
    }
    const campaign = await this.campaigns.personal(ownerId)
    const { id, width, height } = await this.storage.upload(ownerId, 'MAP', file)
    return this.maps.create({ name, campaignId: campaign.id, imageId: id, ...(bounds ?? { width, height }), feetPerPixel: scale })
  }

  async changeMap(ownerId: string, id: string, input: MapUpdate & { dimensions?: MapDimensions }, file?: Upload) {
    const map = await this.getMap(ownerId, id)
    const { dimensions, ...patch } = input
    const bounds = dimensions ? boardDimensions(dimensions, patch.feetPerPixel ?? map.feetPerPixel) : undefined
    if (bounds) this.validateBounds(bounds)
    const image = file && await this.storage.upload(ownerId, 'MAP', file)
    if (!await this.maps.update(ownerId, id, { ...patch, ...bounds, ...(image && { imageId: image.id }) })) {
      throw new ApplicationError('not-found', 'Mapa no encontrado.')
    }
    return this.getMap(ownerId, id)
  }

  async removeMap(ownerId: string, id: string) {
    if (!await this.maps.remove(ownerId, id)) throw new ApplicationError('not-found', 'Mapa no encontrado.')
  }

  private validateBounds({ width, height }: { width: number; height: number }) {
    if (!(width > 0 && width <= 1_000_000 && height > 0 && height <= 1_000_000)) {
      throw new ApplicationError('invalid', 'Las dimensiones del mapa superan el tamaño admitido para esta escala.')
    }
  }

  private async getMap(ownerId: string, id: string) {
    const map = await this.maps.find(ownerId, id)
    if (!map) throw new ApplicationError('not-found', 'Mapa no encontrado.')
    return map
  }
}
