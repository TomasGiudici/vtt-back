import type { Grid } from '../domain/grid'

export interface MapUpdate {
  name?: string
  feetPerPixel?: number
  grid?: Grid | null
}

export interface MapRecord {
  id: string
  name: string
  campaignId: string
  imageId: string | null
  width: number
  height: number
  feetPerPixel: number
  grid: unknown
  createdAt: Date
  updatedAt: Date
}

type Image = Pick<MapRecord, 'imageId' | 'width' | 'height'>

export interface MapRepository {
  list(ownerId: string): Promise<MapRecord[]>
  find(ownerId: string, id: string): Promise<MapRecord | null>
  create(data: Image & { name: string; campaignId: string; feetPerPixel?: number }): Promise<MapRecord>
  update(ownerId: string, id: string, input: MapUpdate & Partial<Image>): Promise<boolean>
  remove(ownerId: string, id: string): Promise<boolean>
}
