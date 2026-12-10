import { Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { setTimeout as delay } from 'node:timers/promises'
import { PrismaClient } from '@prisma/client'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    const attempts = 3
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await this.$connect()
        return
      } catch (error) {
        if (!(error instanceof Error) || !('errorCode' in error) ||
          error.errorCode !== 'P1001' || attempt === attempts) throw error
        Logger.warn(`PostgreSQL inaccesible (P1001). Reintentando en 2 s (${attempt + 1}/${attempts}).`, 'Prisma')
        await delay(2000)
      }
    }
  }
  async onModuleDestroy() { await this.$disconnect() }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
