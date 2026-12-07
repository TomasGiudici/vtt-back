import { Injectable } from '@nestjs/common'
import { createClient } from '@supabase/supabase-js'
import { env } from '../../../config/env'
import type { IdentityLookup } from '../application/identity-lookup'

@Injectable()
export class SupabaseIdentity implements IdentityLookup {
  private readonly auth = createClient(env().SUPABASE_URL, env().SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth

  async find(token: string) {
    const { data, error } = await this.auth.getUser(token)
    const user = data.user
    return error || !user ? null : { id: user.id, email: user.email, confirmed: !!user.email_confirmed_at }
  }
}
