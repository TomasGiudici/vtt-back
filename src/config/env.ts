import { z } from 'zod'

const key = z.string().min(20)
const database = z.url().refine((value) => /^postgres(ql)?:/.test(value), 'Usá una URL PostgreSQL.')
const bucket = z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/)

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  FRONTEND_URL: z.url().transform((url) => new URL(url).origin),
  DATABASE_URL: database,
  DIRECT_URL: database,
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: key,
  SUPABASE_SECRET_KEY: key,
  SUPABASE_CHARACTER_IMAGES_BUCKET: bucket.default('character-images'),
  SUPABASE_CHARACTER_SHEETS_BUCKET: bucket.default('character-sheets'),
  SUPABASE_BATTLE_MAPS_BUCKET: bucket.default('battle-maps'),
  APP_ADMIN_USER_IDS: z.string().default('').transform((list) => list.split(',').map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.uuid())),
  APP_ALLOWED_EMAILS: z.string().default('').transform((list) => list.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))
    .pipe(z.array(z.email())),
})

let settings: z.infer<typeof schema> | undefined

export function env() {
  if (settings) return settings
  const result = schema.safeParse(process.env)
  if (!result.success) throw new Error('Configuración inválida. Revisá .env: ' + Object.keys(result.error.flatten().fieldErrors).join(', '))
  if (result.data.SUPABASE_PUBLISHABLE_KEY === result.data.SUPABASE_SECRET_KEY ||
      result.data.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_secret_')) {
    throw new Error('Las claves pública y privada de Supabase deben configurarse por separado.')
  }
  settings = result.data
  return settings
}
