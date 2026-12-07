import { z } from 'zod'
import { title } from '../../../shared/http/validation'
import { scale, grid } from '../../../shared/http/map-settings'

export { scale }

const feet = z.number().finite().positive()
const dimensions = z.object({ widthFeet: feet, heightFeet: feet })
export const uploadedDimensions = z.object({ widthFeet: z.coerce.number().pipe(feet), heightFeet: z.coerce.number().pipe(feet) })

export const mapUpdate = z.object({
  name: title.optional(),
  feetPerPixel: scale.optional(),
  grid: grid.nullable().optional(),
  dimensions: dimensions.optional(),
})
