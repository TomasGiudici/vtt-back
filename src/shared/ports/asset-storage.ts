import type { AssetKind, Upload } from '../files'

export interface AssetStorage {
  upload(ownerId: string, kind: AssetKind, file?: Upload): Promise<{ id: string; width: number; height: number }>
  read(ownerId: string, id: string): Promise<Uint8Array>
}
