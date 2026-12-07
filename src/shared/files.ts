import { ApplicationError } from './application-error'

export type AssetKind = 'PORTRAIT' | 'PDF' | 'MAP'
export type Upload = { buffer: Buffer; mimetype: string; size: number }
export const maxUpload = 20 * 1024 * 1024
export const limits = { PORTRAIT: 5, PDF: 10, MAP: 20 }

export function validateUpload(file: Upload | undefined, kind: AssetKind): Buffer {
  if (!file?.buffer.length) throw new ApplicationError('invalid', 'Seleccioná un archivo.')
  if (file.buffer.length > limits[kind] * 1024 * 1024) throw new ApplicationError('invalid', 'El archivo supera el límite de ' + limits[kind] + ' MB.')
  if (kind === 'PDF') {
    if (file.buffer.subarray(0, 5).toString() !== '%PDF-') throw new ApplicationError('invalid', 'El archivo no es un PDF válido.')
    return file.buffer
  }
  return file.buffer
}

