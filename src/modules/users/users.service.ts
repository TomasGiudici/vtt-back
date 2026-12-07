import { Injectable } from '@nestjs/common'
import { env } from '../../config/env'
import { PrismaService } from '../../infrastructure/persistence/prisma'

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async profile(userId: string) {
    await this.prisma.user.upsert({ where: { id: userId }, create: { id: userId }, update: {} })
    return { id: userId, admin: env().APP_ADMIN_USER_IDS.includes(userId) }
  }
}
