import { Controller, Get, Module, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Actor, AuthGuard } from '../auth/presentation/auth.guard'
import { UsersService } from './users.service'

@ApiTags('Usuarios')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('users')
  directory() { return this.users.directory() }

  @Get('me')
  profile(@Actor() userId: string) { return this.users.profile(userId) }
}

@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
