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
import { canPreviewDrop, hasNewOverlap, linkedTokenStats, standardizeTokenSizes } from '../src/modules/encounters/domain/encounter'
import type { EncounterInput, TokenInput } from '../src/modules/encounters/domain/encounter'
import type { EncounterRepository, EncounterTransaction } from '../src/modules/encounters/application/encounter-repository'
import { PrismaEncounterRepository } from '../src/modules/encounters/infrastructure/prisma-encounter-repository'
import { characterStats, applyEdits } from '../src/modules/character-sheets/domain/fields'
import { exportPdf, inspectPdf, pdfLib } from '../src/modules/character-sheets/infrastructure/pdf-lib.adapter'
import { CharactersService } from '../src/modules/characters/application/characters.service'
import type { CharacterRepository, SheetContent } from '../src/modules/characters/application/character-repository'
import { PrismaCharacterRepository } from '../src/modules/characters/infrastructure/prisma-character-repository'
import type { PrismaService } from '../src/infrastructure/persistence/prisma'
import { StorageService, StorageUploadException } from '../src/infrastructure/storage/storage'
import { validateUpload } from '../src/shared/files'
import type { AssetStorage } from '../src/shared/ports/asset-storage'

const ownerId = '3f083c81-56fb-4a6f-9d3f-b092f88e1d81'
const id = 'a51e35ba-e1e3-4c22-9f37-aa331b894c8b'

test('da de alta personajes con el nombre leído del PDF o completado en la plantilla', async () => {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage()
  const playerName = pdf.getForm().createTextField('PlayerName')
  playerName.setText('Nombre del jugador')
  playerName.addToPage(page)
  const name = pdf.getForm().createTextField('Nombre del Personaje')
  name.addToPage(page)
  const upload = async () => {
    const buffer = Buffer.from(await pdf.save())
    return { buffer, size: buffer.length, mimetype: 'application/pdf' }
  }
  let uploads = 0
  const characters = {
    create: async (_owner: string, name: string, imageId: string, sheet: SheetContent) => ({
      id, name, imageId, sheet: { ...sheet, characterId: id, revision: 0, createdAt: new Date(), updatedAt: new Date() },
    }),
  } as CharacterRepository
  const storage = { upload: async () => ({ id: String(++uploads) }) } as unknown as AssetStorage
  const service = new CharactersService(characters, storage, pdfLib)
  const image = { buffer: Buffer.from([1]), size: 1, mimetype: 'image/png' }
  await assert.rejects(service.create(ownerId, image, await upload()), /Nombre del personaje/)
  assert.equal(uploads, 0)
  name.setText('  Multinius  ')
  assert.equal((await service.create(ownerId, image, await upload())).name, 'Multinius')
  assert.equal((await service.create(ownerId, image, undefined, { CharacterName: 'Ariadna', Speed: '35' })).stats.speed, 35)
  assert.equal((await service.create(ownerId, image, undefined, { 'CharacterName 2': 'Ariadna' })).name, 'Ariadna')
})

test('valida el destino por radios individuales y convierte las coordenadas de la vista previa', () => {
  const tokens = [{ id: 'small', x: 0, y: 0, sizePx: 40 }, { id: 'large', x: 120, y: 120, sizePx: 100 }]
  const tangent = { id: 'small', x: 162, y: 176 }
  assert.equal(hasNewOverlap([{ ...tokens[0], ...tangent }, tokens[1]], tokens, 0.1, 0.1), false)
  assert.equal(hasNewOverlap([{ ...tokens[0], x: 161.9, y: 176 }, tokens[1]], tokens, 0.1, 0.1), true)
  assert.equal(canPreviewDrop(tokens, 0.1, { ...tangent, x: tangent.x * 2, y: tangent.y * 2 }), true)
  assert.equal(canPreviewDrop(tokens, 0.1, { id: 'small', x: 240, y: 240 }), false)
  assert.equal(canPreviewDrop(tokens, 0.1, { id: 'missing', x: 0, y: 0 }), false)
})

test('una distribución anterior superpuesta se conserva al cambiar de escala y permite separar sus fichas', () => {
  const previous = [{ id: 'a', x: 13.25, y: 10, sizePx: 64 }, { id: 'b', x: 30, y: 10, sizePx: 64 }]
  const scale = 5 / 64
  const currentScale = 0.05
  const current = standardizeTokenSizes(previous.map(token => ({
    ...token, x: token.x * (scale / currentScale), y: token.y * (scale / currentScale),
  })), currentScale)
  assert.equal(hasNewOverlap(current, previous, scale, currentScale), false)
  assert.equal(hasNewOverlap([{ ...current[0], x: 200 }, current[1]], previous, scale, currentScale), false)
  assert.equal(hasNewOverlap([{ ...current[0], x: 30 }, current[1]], previous, scale, currentScale), true)
})

test('el servidor rechaza un destino ocupado antes de escribir y no admite reducir un diámetro en la solicitud', async () => {
  const piece = (id: string, x: number): TokenInput => ({
    id, x, y: 0, name: id, sizePx: 1, faction: 'player', speed: 30, movementSpent: 0,
    characterId: null, imageId: null, bundledIcon: null,
  })
  const tokens = [piece('a', 0), piece('b', 240)]
  const input: EncounterInput = { name: 'Prueba', mapId: null, feetPerPixel: 0.05, grid: null, tokens }
  let revision = 0
  let saved = tokens
  const tx = {
    find: async () => ({ ...input, map: null, revision, tokens: saved, members: [{ userId: ownerId, role: 'DM' }] }),
    update: async () => { revision++; return true },
    linkedCharacters: async () => [],
    ownedPortraitCount: async () => 0,
    replaceTokens: async (_id: string, next: TokenInput[]) => { saved = next },
  } as unknown as EncounterTransaction
  const repo = { transaction: async (run: (value: EncounterTransaction) => unknown) => run(tx) } as EncounterRepository
  const service = new EncountersService(repo, {} as never, {} as AssetStorage)
  await assert.rejects(service.saveEncounter(ownerId, id, { ...input, tokens: [piece('a', 230), tokens[1]] }, 0),
    (error: unknown) => error instanceof ApplicationError && error.code === 'invalid')
  assert.equal(revision, 0)
  assert.equal(saved, tokens)
  const valid = { ...input, tokens: [piece('a', 140), tokens[1]] }
  assert.equal((await service.saveEncounter(ownerId, id, valid, 0)).revision, 1)
  assert.equal(saved[0].sizePx, 100)
  await assert.rejects(service.saveEncounter(ownerId, id, input, 0),
    (error: unknown) => error instanceof ApplicationError && error.code === 'conflict')
  assert.equal(revision, 1)
})

test('el guardado comprueba quién mueve cada ficha y cuánto movimiento gasta', async () => {
  const playerId = 'b6a77f83-d86e-4a76-a563-5369e0f04857'
  const character = { id, ownerId: playerId, name: 'Personaje', imageId: id, values: { Speed: '30' } }
  const playerToken: TokenInput = {
    id: 'player', characterId: id, imageId: id, bundledIcon: null, faction: 'player',
    name: character.name, speed: 30, sizePx: 100, x: 0, y: 0, movementSpent: 10,
  }
  const enemyToken: TokenInput = {
    ...playerToken, id: 'enemy', characterId: null, imageId: null, faction: 'enemy', x: 250, movementSpent: 0,
  }
  let tokens = [playerToken, enemyToken]
  const details = { name: 'Prueba', mapId: null, feetPerPixel: 0.05, grid: null }
  const members = [{ userId: ownerId, role: 'DM' }, { userId: playerId, role: 'PLAYER' }]
  let revision = 0
  const tx = {
    find: async () => ({
      ...details, map: null, revision, members,
      tokens: tokens.map(token => ({ ...token, character: token.characterId ? character : null })),
    }),
    update: async () => { revision++; return true },
    linkedCharacters: async () => [character],
    ownedPortraitCount: async () => 1,
    replaceTokens: async (_id: string, next: TokenInput[]) => { tokens = next },
  } as unknown as EncounterTransaction
  const repo = { transaction: async (run: (value: EncounterTransaction) => unknown) => run(tx) } as EncounterRepository
  const service = new EncountersService(repo, {} as never, {} as AssetStorage)
  const save = (actor: string, player: Partial<TokenInput>, enemy: Partial<TokenInput>) =>
    service.saveEncounter(actor, id, { ...details, tokens: [{ ...tokens[0], ...player }, { ...tokens[1], ...enemy }] }, revision)
  const errorCode = (code: string) => (error: unknown) => error instanceof ApplicationError && error.code === code

  await assert.rejects(save(playerId, {}, { x: 350, movementSpent: 5 }), errorCode('forbidden'))
  await assert.rejects(save(playerId, { x: -100 }, {}), errorCode('invalid'))
  await assert.rejects(save(ownerId, {}, { x: 350 }), errorCode('invalid'))
  assert.equal(revision, 0)

  await save(playerId, { x: -100, movementSpent: 15 }, {})
  await save(ownerId, { x: -1000 }, { x: 350, movementSpent: 5 })
  assert.deepEqual(tokens.map(({ x, movementSpent }) => ({ x, movementSpent })), [
    { x: -1000, movementSpent: 15 }, { x: 350, movementSpent: 5 },
  ])
})

test('firma en una sola operación las imágenes accesibles y omite las que no están disponibles', async () => {
  const inaccessible = '07e5c3d5-61dd-4fd0-ad74-4c149af73b94'
  const unavailable = '999021d0-0ef9-4274-942a-1245d1f439b1'
  let reads = 0
  let signatures = 0
  const storage: StorageService = Object.assign(Object.create(StorageService.prototype), {
    prisma: { storedAsset: { findMany: async ({ where }: { where: Record<string, unknown> }) => {
      reads++
      const encounter = { members: { some: { userId: ownerId } } }
      assert.deepEqual(where, {
        id: { in: [id, inaccessible, unavailable] }, kind: 'PORTRAIT', ready: true,
        OR: [
          { ownerId }, { maps: { some: { encounters: { some: encounter } } } },
          { tokens: { some: { encounter } } }, { character: { some: { tokens: { some: { encounter } } } } },
        ],
      })
      return [{ id, path: 'visible.webp' }, { id: unavailable, path: 'unavailable.webp' }]
    } } },
    bucket: (kind: string) => ({
      createSignedUrls: async (paths: string[], expiresIn: number) => {
        signatures++
        assert.equal(kind, 'PORTRAIT')
        assert.equal(expiresIn, 120)
        assert.deepEqual(paths, ['visible.webp', 'unavailable.webp'])
        return { data: [
          { path: 'unavailable.webp', error: 'not found', signedUrl: null },
          { path: 'visible.webp', error: null, signedUrl: 'https://example.test/portrait' },
        ], error: null }
      },
    }),
  })
  assert.deepEqual(await storage.signPortraits(ownerId, [id, inaccessible, unavailable]), {
    urls: { [id]: 'https://example.test/portrait' },
  })
  assert.equal(reads, 1)
  assert.equal(signatures, 1)
})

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
  assert.deepEqual(requests.map((entry) => (entry as { where: unknown }).where), [{ id, ownerId }, { id, members: { some: { userId: ownerId } } }])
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
  const character = { id: ownerId, ownerId, name: 'Personaje', imageId: id, values: { Speed: '35 pies', CurrentHP: '12' } }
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
  const file = { mimetype: 'image/png', originalname: 'reemplazo.png', size: 1, buffer: Buffer.alloc(1) }
  await assert.rejects(maps.createMap(ownerId, 'Mapa sin medidas'), (error: unknown) =>
    error instanceof ApplicationError && error.code === 'invalid')
  const blank = await maps.createMap(ownerId, 'Mapa vacío', undefined, undefined, { widthFeet: 50, heightFeet: 30 })
  assert.deepEqual([blank.imageId, blank.width, blank.height, blank.feetPerPixel], [null, 1000, 600, 0.05])
  assert.equal(uploads, 0)
  const created = await maps.createMap(ownerId, 'Mapa', file, undefined, { widthFeet: 60, heightFeet: 40 })
  assert.deepEqual([created.imageId, created.width, created.height, created.feetPerPixel], ['image-1', 1200, 800, 0.05])
  const replaced = await maps.changeMap(ownerId, id, {}, file)
  assert.equal(replaced.imageId, 'image-2')
  assert.deepEqual([replaced.width, replaced.height], [1200, 800])
  const resized = await maps.changeMap(ownerId, id, { dimensions: { widthFeet: 60.05, heightFeet: 40 } })
  assert.ok(Math.abs(resized.width * resized.feetPerPixel - 60.05) < 1e-9)
  assert.equal(resized.height * resized.feetPerPixel, 40)
})
