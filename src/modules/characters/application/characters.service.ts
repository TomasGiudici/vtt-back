import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ApplicationError } from '../../../shared/application-error'
import type { AssetStorage } from '../../../shared/ports/asset-storage'
import { validateUpload } from '../../../shared/files'
import type { Upload } from '../../../shared/files'
import { applyEdits, characterName, characterStats } from '../../character-sheets/domain/fields'
import type { PdfValue } from '../../character-sheets/domain/fields'
import type { SheetPdf } from '../../character-sheets/application/sheet-pdf'
import type { CharacterRecord, CharacterRepository } from './character-repository'

function summary(character: CharacterRecord) {
  return { id: character.id, name: character.name, imageId: character.imageId, stats: characterStats(character.sheet?.values ?? {}) }
}

export class CharactersService {
  private template?: Promise<{ file: Upload; parsed: Awaited<ReturnType<SheetPdf['inspect']>> }>

  constructor(private readonly characters: CharacterRepository, private readonly storage: AssetStorage, private readonly pdf: SheetPdf) {}

  private async owned(ownerId: string, id: string) {
    const character = await this.characters.find(ownerId, id)
    if (!character) throw new ApplicationError('not-found', 'Personaje no encontrado.')
    return character
  }

  async list(ownerId: string) { return (await this.characters.list(ownerId)).map(summary) }

  async get(ownerId: string, id: string) { return summary(await this.owned(ownerId, id)) }

  private async inspectPdf(file: Upload | undefined) {
    const bytes = validateUpload(file, 'PDF')
    let parsed: Awaited<ReturnType<SheetPdf['inspect']>>
    try {
      parsed = await this.pdf.inspect(bytes)
    } catch {
      throw new ApplicationError('invalid', 'No se pudo leer el PDF. Comprobá que el archivo esté completo y sin contraseña.')
    }
    if (parsed.fields.length > 3000 || parsed.pages > 120 || JSON.stringify(parsed.values).length > 2_000_000) {
      throw new ApplicationError('invalid', 'La ficha contiene demasiadas páginas o campos.')
    }
    return parsed
  }

  getTemplate() {
    this.template ??= readFile(resolve(__dirname, '../../../../assets/blank-character-sheet.pdf')).then(async buffer => {
      const file: Upload = { buffer, size: buffer.length, mimetype: 'application/pdf' }
      return { file, parsed: await this.inspectPdf(file) }
    }).catch((error: unknown) => {
      this.template = undefined
      throw error
    })
    return this.template
  }

  async create(ownerId: string, image?: Upload, pdf?: Upload, templateEdits?: Record<string, PdfValue>) {
    if (!image || (!pdf && !templateEdits) || (pdf && templateEdits)) {
      throw new ApplicationError('invalid', 'Adjuntá una imagen y elegí cargar un PDF o crear una ficha.')
    }
    const source = pdf ? { file: pdf, parsed: await this.inspectPdf(pdf) } : await this.getTemplate()
    const { fields } = source.parsed
    const values = templateEdits ? applyEdits(fields, source.parsed.values, templateEdits) : source.parsed.values
    const name = characterName(values)
    const asset = await this.storage.upload(ownerId, 'PDF', source.file)
    const portrait = await this.storage.upload(ownerId, 'PORTRAIT', image)
    return summary(await this.characters.create(ownerId, name, portrait.id, { pdfId: asset.id, values, fields }))
  }

  async update(ownerId: string, id: string, name: string, image?: Upload) {
    await this.owned(ownerId, id)
    const uploaded = image && await this.storage.upload(ownerId, 'PORTRAIT', image)
    return summary(await this.characters.update(ownerId, id, name, uploaded?.id))
  }

  async remove(ownerId: string, id: string) {
    if (!await this.characters.remove(ownerId, id)) throw new ApplicationError('not-found', 'Personaje no encontrado.')
  }

  async getSheet(ownerId: string, id: string) {
    const { sheet } = await this.owned(ownerId, id)
    if (!sheet) throw new ApplicationError('not-found', 'Ficha no encontrada.')
    return sheet
  }

  async replaceSheet(ownerId: string, id: string, file?: Upload) {
    const original = await this.getSheet(ownerId, id)
    const { fields, values } = await this.inspectPdf(file)
    const asset = await this.storage.upload(ownerId, 'PDF', file)
    const replacement = { pdfId: asset.id, fields, values }
    if (!await this.characters.updateSheet(id, original.revision, replacement)) {
      throw new ApplicationError('conflict', 'La ficha cambió. Volvé a abrirla antes de reemplazarla.')
    }
    return this.getSheet(ownerId, id)
  }

  async saveSheet(ownerId: string, id: string, revision: number, edits: Record<string, PdfValue>) {
    const { fields, values, revision: actualRevision } = await this.getSheet(ownerId, id)
    if (actualRevision !== revision) throw new ApplicationError('conflict', 'La ficha cambió en otra pestaña.')
    const next = applyEdits(fields, values, edits)
    if (!await this.characters.updateSheet(id, revision, { values: next })) {
      throw new ApplicationError('conflict', 'La ficha cambió en otra pestaña.')
    }
    return { revision: revision + 1 }
  }

  async exportSheet(ownerId: string, id: string) {
    const { sheet, name } = await this.owned(ownerId, id)
    if (!sheet) throw new ApplicationError('not-found', 'Ficha no encontrada.')
    const file = await this.storage.read(ownerId, sheet.pdfId)
    try {
      return { name, bytes: sheet.fields.length ? await this.pdf.export(file, sheet.values) : file }
    } catch {
      throw new ApplicationError('invalid', 'El PDF no admite exportar uno de los valores editados. Revisá los caracteres ingresados.')
    }
  }
}
