const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const test = require('node:test')

const base = process.env.VTT_TEST_API ?? 'http://localhost:3000'
const actor = process.env.VTT_TEST_TOKEN
const other = process.env.VTT_TEST_OTHER_TOKEN

function send(path, { token = actor, body, ...otherOptions } = {}) {
  const headers = new Headers()
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (typeof body === 'string') headers.set('Content-Type', 'application/json')
  return fetch(base + path, { ...otherOptions, headers, body })
}

async function expectResponse(path, expected, init) {
  const response = await send(path, init)
  assert.equal(response.status, expected, path + ': ' + (response.ok ? '' : await response.clone().text()))
  return response
}

test('registro de recursos, edición PDF, aislamiento y persistencia desde REST', { skip: !actor || !other }, async () => {
  const { PDFDocument } = require('pdf-lib')
  const sharp = require('sharp')
  const run = 'Prueba VTT ' + randomUUID()
  const pdf = await PDFDocument.create()
  const page = pdf.addPage()
  const name = pdf.getForm().createTextField('CharacterName')
  name.setText(run)
  name.addToPage(page)
  const speed = pdf.getForm().createTextField('Speed')
  speed.setText('30')
  speed.addToPage(page)
  const file = new Blob([await pdf.save()], { type: 'application/pdf' })
  const png = await sharp({ create: { width: 80, height: 80, channels: 3, background: '#342e42' } }).png().toBuffer()
  const image = new Blob([png], { type: 'image/png' })
  const created = []
  try {
    await expectResponse('/characters', 401, { token: '' })
    await expectResponse('/me', 200)
    await expectResponse('/me', 200, { token: other })

    const registration = new FormData()
    registration.set('image', image, 'portrait.png')
    registration.set('pdf', file, 'sheet.pdf')
    const character = await (await expectResponse('/characters', 201, { method: 'POST', body: registration })).json()
    created.push('/characters/' + character.id)
    assert.equal(character.name, run)
    assert.equal(character.stats.speed, 30)
    await expectResponse('/characters/' + character.id, 404, { token: other })
    await expectResponse('/files/' + character.imageId + '/url', 404, { token: other })

    const sheetUrl = '/characters/' + character.id + '/sheet'
    const sheet = await (await expectResponse(sheetUrl, 200)).json()
    await expectResponse(sheetUrl, 200, { method: 'PATCH', body: JSON.stringify({ revision: sheet.revision, edits: { Speed: '35' } }) })
    const persisted = await (await expectResponse(sheetUrl, 200)).json()
    assert.equal(persisted.values.Speed, '35')
    const downloaded = await expectResponse(sheetUrl + '/export', 200)
    const result = await PDFDocument.load(await downloaded.arrayBuffer())
    assert.equal(result.getForm().getTextField('Speed').getText(), '35')

    const replacement = new FormData()
    replacement.set('pdf', file, 'replacement.pdf')
    const newSheet = await (await expectResponse(sheetUrl, 200, { method: 'PUT', body: replacement })).json()
    assert.notEqual(newSheet.pdfId, sheet.pdfId)
    assert.equal(newSheet.values.Speed, '30')

    const mapData = new FormData()
    mapData.set('name', run)
    mapData.set('image', image, 'map.png')
    mapData.set('feetPerPixel', '0.25')
    const map = await (await expectResponse('/maps', 201, { method: 'POST', body: mapData })).json()
    created.push('/maps/' + map.id)
    assert.equal(map.feetPerPixel, 0.25)
    const encounter = {
      name: run, mapId: map.id, feetPerPixel: 0.25, grid: null,
      tokens: [{ id: randomUUID(), name: run, faction: 'player', x: 25.5, y: 10,
        movementSpent: 12.5, speed: 30, sizePx: 64, imageId: null, bundledIcon: null, characterId: character.id }],
    }
    const combat = await (await expectResponse('/encounters', 201, { method: 'POST', body: JSON.stringify(encounter) })).json()
    created.push('/encounters/' + combat.id)
    const route = '/encounters/' + combat.id
    await expectResponse(route, 404, { token: other })
    const updated = { ...encounter, revision: combat.revision, tokens: [{ ...encounter.tokens[0], x: 27.5 }] }
    await expectResponse(route, 200, { method: 'PUT', body: JSON.stringify(updated) })
    await expectResponse(route, 409, { method: 'PUT', body: JSON.stringify(updated) })
    const persistedBoard = await (await expectResponse(route, 200)).json()
    assert.equal(persistedBoard.tokens[0].x, 27.5)
    assert.equal(persistedBoard.tokens[0].movementSpent, 12.5)

    const invitedUser = await (await expectResponse('/me', 200, { token: other })).json()
    const directory = await (await expectResponse('/users', 200)).json()
    assert.ok(directory.some(user => user.id === invitedUser.id))
    const shared = await (await expectResponse('/encounters', 201, {
      method: 'POST', body: JSON.stringify({ ...encounter, playerIds: [invitedUser.id, invitedUser.id] }),
    })).json()
    const sharedRoute = '/encounters/' + shared.id
    created.push(sharedRoute)
    assert.equal(shared.members.length, 2)
    assert.equal(shared.members.find(member => member.userId === invitedUser.id).role, 'PLAYER')
    assert.ok(shared.members.some(member => member.role === 'DM'))
    await expectResponse(sharedRoute, 200, { token: other })
    await expectResponse('/files/' + character.imageId + '/url', 200, { token: other })
    await expectResponse(sharedRoute, 200, { token: other, method: 'PUT',
      body: JSON.stringify({ ...encounter, revision: shared.revision }) })

    const maplessCombat = await (await expectResponse('/encounters', 201, {
      method: 'POST', body: JSON.stringify({ ...encounter, mapId: null, tokens: [] }),
    })).json()
    const maplessRoute = '/encounters/' + maplessCombat.id
    created.push(maplessRoute)
    await expectResponse('/maps/' + map.id, 204, { method: 'DELETE' })
    await expectResponse(route, 404)
    await expectResponse(maplessRoute, 200)
    await expectResponse('/characters/' + character.id, 200)
  } finally {
    for (const route of created.reverse()) await send(route, { method: 'DELETE' })
  }
})
