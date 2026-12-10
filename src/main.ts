import 'reflect-metadata'
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { ApplicationError } from './shared/application-error'
import { AppModule } from './app.module'
import { DragPreview } from './modules/encounters/presentation/drag-preview'
import { env } from './config/env'
import { StorageUploadException } from './infrastructure/storage/storage'

type Request = { ip?: string; method: string; route?: { path?: string } }
type Response = {
  status(code: number): Response
  setHeader(name: string, value: string): void
  json(body: unknown): void
}

@Catch()
class Errors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>()
    const status = error instanceof ApplicationError ? { invalid: 400, forbidden: 403, 'not-found': 404, conflict: 409 }[error.code]
      : error instanceof HttpException ? error.getStatus() : 500
    const message = error instanceof ApplicationError || (error instanceof HttpException && status < 500) || error instanceof StorageUploadException ? error.message
      : status === 503 ? 'El servicio de archivos no está disponible. Reintentá en unos segundos.'
        : 'Ocurrió un error inesperado.'
    if (status >= 500) {
      const request = host.switchToHttp().getRequest<Request>()
      const route = request.route?.path ?? '(sin ruta)'
      const details = [request.method, route, String(status)]
      if (error instanceof Error) {
        details.push(error.name)
        const cause = error.cause instanceof Error ? error.cause : undefined
        for (const failure of [error, cause]) {
          if (!failure) continue
          const code = 'code' in failure ? failure.code : 'errorCode' in failure ? failure.errorCode : undefined
          if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(code)) details.push(code)
        }
        const source = error.stack?.split('\n').find(line => /^\s+at /.test(line) && /[\\/]src[\\/]/.test(line) && !line.includes('node_modules'))
        if (source) details.push(source.trim())
      }
      Logger.error(details.join(' '), 'HTTP')
    }
    response.status(status).json({ statusCode: status, message })
  }
}

async function bootstrap() {
  const settings = env()
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    abortOnError: false,
    logger: ['log', 'warn', 'error'],
  })
  app.enableShutdownHooks()
  app.getHttpAdapter().getInstance().disable('x-powered-by')
  if (settings.NODE_ENV === 'production') app.getHttpAdapter().getInstance().set('trust proxy', 1)
  app.enableCors({ origin: settings.FRONTEND_URL, allowedHeaders: ['Authorization', 'Content-Type'], methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] })
  const counts = new Map<string, number>()
  const timer = setInterval(() => counts.clear(), 60_000)
  timer.unref()
  app.use((req: Request, res: Response, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    const ip = req.ip ?? 'unknown'
    const count = (counts.get(ip) ?? 0) + 1
    if (count > 240 || (!counts.has(ip) && counts.size >= 20_000)) {
      res.setHeader('Retry-After', '60')
      res.status(429).json({ message: 'Demasiadas solicitudes. Reintentá en un minuto.' })
      return
    }
    counts.set(ip, count)
    next()
  })
  app.useBodyParser('json', { limit: '2mb' })
  app.useGlobalFilters(new Errors())
  const document = SwaggerModule.createDocument(app, new DocumentBuilder()
    .setTitle('Cielo Gris VTT').setVersion('0.1.0').addBearerAuth().build())
  SwaggerModule.setup('docs', app, document)
  app.get(DragPreview).attach(app.getHttpServer(), settings.FRONTEND_URL)
  await app.listen(settings.PORT, '0.0.0.0')
}

void bootstrap().catch((error: unknown) => {
  let message = 'No se pudo iniciar la API.'
  if (error instanceof Error) {
    if (/^(Configuración inválida|Las claves)/.test(error.message)) {
      message = error.message
    } else {
      const code = 'errorCode' in error ? error.errorCode : 'code' in error ? error.code : undefined
      const reasons: Record<string, string> = {
        P1000: 'PostgreSQL rechazó las credenciales de DATABASE_URL.',
        P1001: 'No se pudo conectar al host y puerto de DATABASE_URL. Revisá la conectividad y el estado del proyecto en Supabase.',
        P1002: 'PostgreSQL tardó demasiado en responder.',
        P1013: 'La cadena de conexión de PostgreSQL tiene un formato inválido.',
        EADDRINUSE: 'El puerto configurado para la API ya está ocupado.',
      }
      if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(code)) {
        message += ' ' + code + '. ' + (reasons[code] ?? error.name)
      } else {
        message += ' ' + error.name
      }
    }
  }
  console.error(message)
  process.exitCode = 1
})
