export const IDENTITY_LOOKUP = Symbol('IdentityLookup')

export interface IdentityLookup {
  find(token: string): Promise<{ id: string; email?: string; confirmed: boolean } | null>
}
