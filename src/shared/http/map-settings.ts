import { z } from 'zod'

export const scale = z.number().finite().positive().refine((value) => Number.isFinite(1000 / value))
export const grid = z.object({ visible: z.boolean(), sizePx: z.number().min(8).max(600) })
