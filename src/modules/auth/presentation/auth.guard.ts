import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common'
import { env } from '../../../config/env'
import { IDENTITY_LOOKUP } from '../application/identity-lookup'
import type { IdentityLookup } from '../application/identity-lookup'

type AuthRequest = { headers: { authorization?: string }; userId?: string }

export function bearerToken(header?: string): string | undefined {
  return /^Bearer ([A-Za-z0-9._~-]{20,8192})$/i.exec(header ?? '')?.[1]
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(IDENTITY_LOOKUP) private readonly identity: IdentityLookup) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>()
    const token = bearerToken(request.headers.authorization)
    if (!token) throw new UnauthorizedException('Iniciá sesión para continuar.')
    const user = await this.identity.find(token)
    if (!user || !user.confirmed) {
      throw new UnauthorizedException('Tu sesión venció o el correo todavía no está confirmado.')
    }
    const allowed = env().APP_ALLOWED_EMAILS
    if (allowed.length && !allowed.includes(user.email?.toLowerCase() ?? '')) {
      throw new ForbiddenException('Este correo no tiene acceso a Cielo Gris.')
    }
    request.userId = user.id
    return true
  }
}

export const Actor = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<AuthRequest>().userId,
)

