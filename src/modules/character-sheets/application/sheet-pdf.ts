import type { PdfFieldInfo, PdfValue } from '../domain/fields'

export interface SheetPdf {
  inspect(bytes: Uint8Array): Promise<{ pages: number; fields: PdfFieldInfo[]; values: Record<string, PdfValue> }>
  export(bytes: Uint8Array, values: Record<string, PdfValue>): Promise<Uint8Array>
}
