import { Global, Module } from '@nestjs/common'
import { IDENTITY_LOOKUP } from './application/identity-lookup'
import { SupabaseIdentity } from './infrastructure/supabase-identity'
import { AuthGuard } from './presentation/auth.guard'

@Global()
@Module({ providers: [AuthGuard, { provide: IDENTITY_LOOKUP, useClass: SupabaseIdentity }], exports: [AuthGuard, IDENTITY_LOOKUP] })
export class AuthModule {}
