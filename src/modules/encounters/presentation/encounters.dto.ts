import { z } from 'zod'
import { resourceId, title } from '../../../shared/http/validation'

import { scale, grid } from '../../../shared/http/map-settings'

const coordinate = z.number().finite().min(-1_000_000).max(1_000_000)
const token = z.object({
  id: resourceId,
  name: title,
  characterId: resourceId.nullable(),
  imageId: resourceId.nullable(),
  bundledIcon: z.enum(['paladin.jpg', 'monje.jpg', 'abadon.jpg', 'centinela.jpg']).nullable(),
  faction: z.enum(['player', 'ally', 'enemy']),
  speed: z.number().min(0).max(1000),
  sizePx: z.number().min(1).max(12000),
  x: coordinate,
  y: coordinate,
  movementSpent: z.number().min(0).max(1000),
})

export const encounterInput = z.object({
  name: title,
  mapId: resourceId.nullable(),
  feetPerPixel: scale,
  grid: grid.nullable(),
  tokens: z.array(token).max(150).refine((tokens) => new Set(tokens.map((item) => item.id)).size === tokens.length),
})
export const encounterCreate = encounterInput.extend({ playerIds: z.array(resourceId).default([]) })
export const encounterUpdate = encounterInput.extend({ revision: z.number().int().nonnegative() })
