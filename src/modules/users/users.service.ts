import { Injectable } from '@nestjs/common'
import { env } from '../../config/env'
import { PrismaService } from '../../infrastructure/persistence/prisma'

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  directory() {
    return this.prisma.$queryRaw<{ id: string; email: string }[]>`
      SELECT id, COALESCE(NULLIF(email, ''), id::text) AS email FROM auth.users
      WHERE deleted_at IS NULL ORDER BY lower(email), id`
  }

  async profile(userId: string) {
    await this.prisma.user.upsert({ where: { id: userId }, create: { id: userId }, update: {} })
    return { id: userId, admin: env().APP_ADMIN_USER_IDS.includes(userId) }
  }
}
