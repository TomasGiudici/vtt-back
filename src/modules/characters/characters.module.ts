import { Module } from '@nestjs/common'
import { StorageService } from '../../infrastructure/storage/storage'
import { pdfLib } from '../character-sheets/infrastructure/pdf-lib.adapter'
import { CharactersService } from './application/characters.service'
import { PrismaCharacterRepository } from './infrastructure/prisma-character-repository'
import { CharactersController } from './presentation/characters.controller'

@Module({
  controllers: [CharactersController],
  providers: [PrismaCharacterRepository, {
    provide: CharactersService,
    inject: [PrismaCharacterRepository, StorageService],
    useFactory: (characters: PrismaCharacterRepository, storage: StorageService) => new CharactersService(characters, storage, pdfLib),
  }],
})
export class CharactersModule {}
