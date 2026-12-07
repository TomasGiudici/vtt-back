import { BadRequestException } from '@nestjs/common'
import { z } from 'zod'

export const resourceId = z.uuid()
export const title = z.string().trim().min(1).max(100)

export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new BadRequestException(issue.path.length ? 'Revisá el campo ' + issue.path.join('.') + '.' : 'Los datos enviados no son válidos.')
  }
  return result.data
}
