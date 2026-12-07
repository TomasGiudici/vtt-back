import {
  PDFCheckBox, PDFDocument, PDFDropdown, PDFField, PDFOptionList, PDFRadioGroup, PDFTextField,
} from 'pdf-lib'

import { validValue } from '../domain/fields'
import type { PdfFieldInfo, PdfValue } from '../domain/fields'
import type { SheetPdf } from '../application/sheet-pdf'

function loadSheetPdf(bytes: Uint8Array) {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tailStart = Math.max(0, file.length - 1024)
  const tail = file.toString('latin1', tailStart)
  // Some editors append a broken duplicate trailer after a complete PDF revision.
  const duplicate = /(?:^|[\r\n])startxref\s+(\d+)\s+%%EOF[\r\n]+(?=artxref\s+\d+\s+%%EOF\s*$)/.exec(tail)
  if (duplicate) {
    const xref = Number(duplicate[1])
    if (xref < tailStart + duplicate.index && /^xref[\r\n]/.test(file.toString('latin1', xref, xref + 5))) {
      bytes = bytes.subarray(0, tailStart + duplicate.index + duplicate[0].length)
    }
  }
  return PDFDocument.load(bytes, { updateMetadata: false })
}

function readField(field: PDFField): { info: PdfFieldInfo; value: PdfValue } | undefined {
  const common = { name: field.getName(), readonly: field.isReadOnly() }
  if (field instanceof PDFTextField) return {
    info: { ...common, kind: 'text', multiline: field.isMultiline(), maxLength: field.getMaxLength(), readonly: common.readonly || field.isPassword() || field.isFileSelector() },
    value: field.getText() ?? '',
  }
  if (field instanceof PDFCheckBox) return { info: { ...common, kind: 'checkbox' }, value: field.isChecked() }
  if (field instanceof PDFRadioGroup) return {
    info: { ...common, kind: 'radio', options: field.getOptions() },
    value: field.getSelected() ?? '',
  }
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) return {
    info: { ...common, kind: field instanceof PDFDropdown ? 'select' : 'options', options: field.getOptions(), multiple: field.isMultiselect() },
    value: field.isMultiselect() ? field.getSelected() : field.getSelected()[0] ?? '',
  }
}

export async function inspectPdf(bytes: Uint8Array) {
  const doc = await loadSheetPdf(bytes)
  const form = doc.getForm()
  const fields: PdfFieldInfo[] = []
  const values: Record<string, PdfValue> = Object.create(null)
  for (const field of form.getFields()) {
    const result = readField(field)
    if (!result) continue
    fields.push(result.info)
    values[result.info.name] = result.value
  }
  return { pages: doc.getPageCount(), fields, values }
}

export async function exportPdf(bytes: Uint8Array, values: Record<string, PdfValue>) {
  const doc = await loadSheetPdf(bytes)
  const form = doc.getForm()
  for (const field of form.getFields()) {
    const original = readField(field)
    if (!original || !Object.hasOwn(values, original.info.name)) continue
    const value = values[original.info.name]
    if (!validValue(original.info, value) || JSON.stringify(value) === JSON.stringify(original.value)) continue
    if (field instanceof PDFTextField && typeof value === 'string') field.setText(value)
    if (field instanceof PDFCheckBox) value ? field.check() : field.uncheck()
    if (field instanceof PDFRadioGroup && typeof value === 'string') value ? field.select(value) : field.clear()
    if ((field instanceof PDFDropdown || field instanceof PDFOptionList) && typeof value !== 'boolean') value ? field.select(value) : field.clear()
  }
  return doc.save()
}

export const pdfLib: SheetPdf = { inspect: inspectPdf, export: exportPdf }
