import 'reflect-metadata'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { ApplicationError } from '../src/shared/application-error'
import { bearerToken } from '../src/modules/auth/presentation/auth.guard'
import { MapsService } from '../src/modules/maps/application/maps.service'
import type { MapRecord, MapRepository } from '../src/modules/maps/application/map-repository'
import { EncountersService } from '../src/modules/encounters/application/encounters.service'
import { linkedTokenStats } from '../src/modules/encounters/domain/encounter'
import { PrismaEncounterRepository } from '../src/modules/encounters/infrastructure/prisma-encounter-repository'
import { characterStats, applyEdits } from '../src/modules/character-sheets/domain/fields'
import { exportPdf, inspectPdf, pdfLib } from '../src/modules/character-sheets/infrastructure/pdf-lib.adapter'
import { CharactersService } from '../src/modules/characters/application/characters.service'
import { PrismaCharacterRepository } from '../src/modules/characters/infrastructure/prisma-character-repository'
import type { PrismaService } from '../src/infrastructure/persistence/prisma'
import { StorageUploadException } from '../src/infrastructure/storage/storage'
import { validateUpload } from '../src/shared/files'
import type { AssetStorage } from '../src/shared/ports/asset-storage'

const ownerId = '3f083c81-56fb-4a6f-9d3f-b092f88e1d81'
const id = 'a51e35ba-e1e3-4c22-9f37-aa331b894c8b'

test('la carga diferencia el archivo y la causa sin devolver el error crudo de Supabase', () => {
  const pdf = new StorageUploadException('PDF', { statusCode: '404', message: 'diagnóstico privado' })
  assert.equal(pdf.getStatus(), 503)
  assert.match(pdf.message, /ficha PDF.*bucket/)
  assert.doesNotMatch(pdf.message, /diagnóstico privado/)
  const portrait = new StorageUploadException('PORTRAIT', { status: 403 })
  assert.match(portrait.message, /imagen del personaje.*credenciales/)
})

test('la API exige un encabezado Bearer válido antes de consultar Supabase', () => {
  assert.equal(bearerToken(undefined), undefined)
  assert.equal(bearerToken('Basic secret'), undefined)
  const token = 'some-supabase-access-token.with.jwt'
  assert.equal(bearerToken('Bearer ' + token), token)
})

test('la extracción, las ediciones y la exportación conservan un AcroForm multipágina', async () => {
  const doc = await PDFDocument.create()
  const first = doc.addPage()
  const second = doc.addPage()
  first.drawText('Cielo Gris')
  const form = doc.getForm()
  const speed = form.createTextField('Speed')
  speed.setText('30 ft')
  speed.addToPage(first)
  const inspiration = form.createCheckBox('Inspiration')
  inspiration.addToPage(second)
  const race = form.createDropdown('Race')
  race.addOptions(['Humano', 'Elfo'])
  race.select('Humano')
  race.addToPage(second)
  const readonly = form.createTextField('Readonly')
  readonly.enableReadOnly()
  readonly.setText('Fijo')
  readonly.addToPage(first)

  const original = await doc.save()
  const definition = await inspectPdf(original)
  assert.equal(definition.pages, 2)
  assert.equal(characterStats(definition.values).speed, 30)
  const updated = applyEdits(definition.fields, definition.values, { Speed: '42,5 pies', Inspiration: true, Race: 'Elfo' })
  assert.equal(characterStats(updated).speed, 42.5)
  assert.throws(() => applyEdits(definition.fields, updated, { Readonly: 'No' }), (error: unknown) => error instanceof ApplicationError && error.code === 'invalid')
  assert.throws(() => applyEdits(definition.fields, updated, { Race: 'Inexistente' }), (error: unknown) => error instanceof ApplicationError && error.code === 'invalid')
  const reopened = await inspectPdf(await exportPdf(original, updated))
  assert.deepEqual({ ...reopened.values }, updated)
  assert.equal(reopened.pages, 2)
  assert.equal((await inspectPdf(original)).values.Speed, '30 ft')
})

test('lee y exporta una ficha con un cierre duplicado e incompleto', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  const speed = doc.getForm().createTextField('Speed')
  speed.setText('30')
  speed.addToPage(page)
  const original = await doc.save({ useObjectStreams: false })
  const malformed = Buffer.concat([original, Buffer.from('\r\nartxref\r\n123\r\n%%EOF\r\n')])
  const inspected = await inspectPdf(malformed)
  assert.equal(inspected.pages, 1)
  assert.equal(inspected.values.Speed, '30')
  const updated = await exportPdf(malformed, { Speed: '35' })
  assert.equal((await inspectPdf(updated)).values.Speed, '35')
})

test('la persistencia aplica ediciones por revisión y rechaza una revisión obsoleta', async () => {
  const sheet = {
    revision: 3, fields: [{ name: 'Speed', kind: 'text', readonly: false }],
    values: { Speed: '30' }, pdfId: 'previous',
  }
  const prisma = {
    character: { findFirst: async () => ({ sheet }) },
    characterSheet: { updateMany: async ({ where, data }: { where: { revision: number }; data: { values: typeof sheet.values } }) => {
      if (where.revision !== sheet.revision) return { count: 0 }
      sheet.revision++
      sheet.values = data.values
      return { count: 1 }
    } },
  } as unknown as PrismaService
  const service = new CharactersService(new PrismaCharacterRepository(prisma), {} as AssetStorage, pdfLib)
  assert.deepEqual(await service.saveSheet(ownerId, id, 3, { Speed: '45' }), { revision: 4 })
  assert.deepEqual(sheet.values, { Speed: '45' })
  await assert.rejects(service.saveSheet(ownerId, id, 3, { Speed: '90' }), (error: unknown) => error instanceof ApplicationError && error.code === 'conflict')
})

test('los accesos a personajes y combates se filtran por propietario', async () => {
  const requests: unknown[] = []
  const findFirst = async (query: unknown) => { requests.push(query); return null }
  const prisma = { character: { findFirst }, encounter: { findFirst } } as unknown as PrismaService
  await assert.rejects(new CharactersService(new PrismaCharacterRepository(prisma), {} as AssetStorage, pdfLib).get(ownerId, id), (error: unknown) => error instanceof ApplicationError && error.code === 'not-found')
  await assert.rejects(new EncountersService(new PrismaEncounterRepository(prisma), {} as never, {} as AssetStorage).getEncounter(ownerId, id), (error: unknown) => error instanceof ApplicationError && error.code === 'not-found')
  assert.deepEqual(requests.map((entry) => (entry as { where: unknown }).where), [{ id, ownerId }, { id, campaign: { ownerId } }])
})

test('rechaza archivos inválidos sin acceder al bucket', () => {
  assert.throws(() => validateUpload({ buffer: Buffer.from('no es un PDF'), mimetype: 'application/pdf', size: 13 }, 'PDF'), (error: unknown) => error instanceof ApplicationError && error.code === 'invalid')
  const tooLarge = Buffer.alloc(5 * 1024 * 1024 + 1)
  assert.throws(() => validateUpload({ buffer: tooLarge, mimetype: 'image/png', size: tooLarge.length }, 'PORTRAIT'), (error: unknown) => error instanceof ApplicationError && error.code === 'invalid')
})

test('la ficha original de referencia conserva las páginas y permite editar Speed', { skip: !process.env.VTT_TEST_PDF }, async () => {
  const original = await readFile(process.env.VTT_TEST_PDF!)
  const info = await inspectPdf(original)
  assert.equal(info.pages, 5)
  assert.ok(info.fields.length > 20)
  assert.ok(info.fields.some(({ name }) => name === 'Speed'))
  const values = applyEdits(info.fields, info.values, { Speed: '35' })
  const roundTrip = await inspectPdf(await exportPdf(original, values))
  assert.equal(roundTrip.pages, 5)
  assert.equal(characterStats(roundTrip.values).speed, 35)
})

test('las fichas vinculadas usan los datos del personaje y conservan la velocidad si Speed está vacío', () => {
  const token = {
    id, characterId: ownerId, imageId: null, bundledIcon: null, faction: 'player' as const,
    name: 'Ficha', speed: 25, sizePx: 64, x: 0, y: 0, movementSpent: 5,
  }
  const character = { id: ownerId, name: 'Personaje', imageId: id, values: { Speed: '35 pies', CurrentHP: '12' } }
  const linked = linkedTokenStats(token, character)
  assert.equal(linked.name, character.name)
  assert.equal(linked.imageId, id)
  assert.equal(linked.speed, 35)
  assert.equal(linked.stats.hp, 12)
  assert.equal(linkedTokenStats(token, { ...character, values: {} }).speed, 25)
})

test('el mapa usa ambos tamaños en pies y conserva su superficie al reemplazar la imagen', async () => {
  let map: MapRecord
  const repo: Pick<MapRepository, 'find' | 'create' | 'update'> = {
    find: async () => map,
    create: async (input) => map = { ...input, id, feetPerPixel: input.feetPerPixel!, grid: null, createdAt: new Date(), updatedAt: new Date() },
    update: async (_actor, _id, patch) => { map = { ...map, ...patch }; return true },
  }
  let uploads = 0
  const maps = new MapsService(repo as MapRepository, { personal: async () => ({ id: ownerId }) }, {
    upload: async () => ({ id: 'image-' + ++uploads, width: 1200, height: 900 }),
    read: async () => new Uint8Array(),
  })
  const created = await maps.createMap(ownerId, 'Mapa', undefined, undefined, { widthFeet: 60, heightFeet: 40 })
  assert.deepEqual([created.width, created.height, created.feetPerPixel], [768, 512, 5 / 64])
  const file = { mimetype: 'image/png', originalname: 'reemplazo.png', size: 1, buffer: Buffer.alloc(1) }
  const replaced = await maps.changeMap(ownerId, id, {}, file)
  assert.equal(replaced.imageId, 'image-2')
  assert.deepEqual([replaced.width, replaced.height], [768, 512])
  const resized = await maps.changeMap(ownerId, id, { dimensions: { widthFeet: 60.05, heightFeet: 40 } })
  assert.equal(resized.width * resized.feetPerPixel, 60.05)
  assert.equal(resized.height * resized.feetPerPixel, 40)
})
