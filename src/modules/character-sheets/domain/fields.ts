import { ApplicationError } from '../../../shared/application-error'

export type PdfValue = string | boolean | string[]
export interface PdfFieldInfo {
  name: string
  kind: 'text' | 'checkbox' | 'radio' | 'select' | 'options'
  readonly: boolean
  options?: string[]
  multiple?: boolean
  multiline?: boolean
  maxLength?: number
}

export function validValue(field: PdfFieldInfo, value: PdfValue) {
  if (field.readonly) return false
  if (field.kind === 'checkbox') return typeof value === 'boolean'
  if (field.kind === 'text') return typeof value === 'string' && value.length <= (field.maxLength ?? 20000)
  if (field.multiple) return Array.isArray(value) && value.every((entry) => field.options?.includes(entry))
  return typeof value === 'string' && (value === '' || field.options?.includes(value))
}

export function characterStats(values: Record<string, PdfValue>) {
  function numeric(names: string[]) {
    const raw = names.map((name) => values[name]).find((value): value is string => typeof value === 'string' && value.trim() !== '')
    const match = raw?.trim().match(/^([+-]?\d+(?:[.,]\d+)?)(?:\s*(?:feet|ft\.?|pies|'))?$/i)
    if (!match) return null
    const result = Number(match[1].replace(',', '.'))
    return Number.isFinite(result) ? result : null
  }
  const speed = numeric(['Speed', 'Velocidad'])
  return {
    speed: speed !== null && speed >= 0 && speed <= 1000 ? speed : null,
    maxHp: numeric(['HPMax', 'MaxHP']),
    hp: numeric(['CurrentHP', 'HPCurrent']),
    temporaryHp: numeric(['TempHP', 'HPTemp']),
  }
}

export function applyEdits(fields: PdfFieldInfo[], saved: Record<string, PdfValue>, edits: Record<string, PdfValue>) {
  const allowed = new Map(fields.map((field) => [field.name, field]))
  const next = { ...saved }
  for (const [name, value] of Object.entries(edits)) {
    const field = allowed.get(name)
    if (!field || !validValue(field, value) || ['__proto__', 'constructor', 'prototype'].includes(name)) {
      throw new ApplicationError('invalid', 'Uno de los campos no admite ese valor o es de solo lectura.')
    }
    next[name] = value
  }
  return next
}

