import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { BadRequestException, ForbiddenException, Global, Injectable, Logger, Module, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common'
import sharp from 'sharp'
import { env } from '../../config/env'
import { PrismaService } from '../persistence/prisma'

import { limits, validateUpload } from '../../shared/files'
import type { AssetKind, Upload } from '../../shared/files'
import type { AssetStorage } from '../../shared/ports/asset-storage'

const uploadTargets = { PORTRAIT: 'la imagen del personaje', PDF: 'la ficha PDF', MAP: 'la imagen del mapa' }

type StorageFailure = { message?: string; code?: string; status?: number | string; statusCode?: number | string }

export class StorageUploadException extends ServiceUnavailableException {
  constructor(kind: AssetKind, error: StorageFailure) {
    const status = Number(error.statusCode ?? error.status)
    const target = uploadTargets[kind]
    const reason = error.code === 'NoSuchBucket' || status === 404 || /^bucket not found\.?$/i.test(error.message ?? '')
      ? 'El bucket configurado no existe o Supabase no permite acceder a él.'
      : status === 401 || status === 403 || ['InvalidJWT', 'AccessDenied'].includes(error.code ?? '')
        ? 'Supabase rechazó los permisos o las credenciales del backend.'
        : status === 413 || error.code === 'EntityTooLarge'
          ? 'El archivo supera el límite configurado en Supabase Storage.'
          : status === 415 || error.code === 'InvalidMimeType'
            ? 'El bucket de Supabase no permite este tipo de archivo.'
            : 'Supabase Storage no respondió o devolvió un error.'
    super('No se pudo subir ' + target + '. ' + reason)
  }
}

@Injectable()
export class StorageService implements AssetStorage, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageService.name)
  private readonly client = createClient(env().SUPABASE_URL, env().SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  private timer?: ReturnType<typeof setInterval>
  private cleaning = false

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.cleanup(), 15 * 60_000)
    this.timer.unref()
  }

  onModuleDestroy() { clearInterval(this.timer) }

  private bucket(kind: AssetKind) {
    const settings = env()
    return this.client.storage.from({
      PDF: settings.SUPABASE_CHARACTER_SHEETS_BUCKET,
      MAP: settings.SUPABASE_BATTLE_MAPS_BUCKET,
      PORTRAIT: settings.SUPABASE_CHARACTER_IMAGES_BUCKET,
    }[kind])
  }

  async upload(ownerId: string, kind: AssetKind, file: Upload | undefined) {
    let bytes = validateUpload(file, kind)
    let width = 0
    let height = 0
    const contentType = kind === 'PDF' ? 'application/pdf' : 'image/webp'
    if (kind !== 'PDF') {
      try {
        const image = sharp(bytes, { limitInputPixels: 50_000_000, failOn: 'warning' })
        const meta = await image.metadata()
        if (!meta.width || !meta.height || !['jpeg', 'png', 'webp', 'gif'].includes(meta.format)) throw new Error()
        width = meta.autoOrient.width
        height = meta.autoOrient.height
        const maxSide = kind === 'MAP' ? 4096 : 768
        const output = image.rotate().resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
        bytes = await output.clone().webp({ quality: 84 }).toBuffer()
        if (bytes.length > (kind === 'MAP' ? 2_000_000 : 200_000)) bytes = await output.webp({ quality: 73 }).toBuffer()
        if (bytes.length > limits[kind] * 1024 * 1024) throw new Error()
      } catch {
        throw new BadRequestException('Usá una imagen JPG, PNG, WebP o GIF válida. Límite de 50 megapíxeles.')
      }
    }
    const id = randomUUID()
    const path = ownerId + '/' + id + (kind === 'PDF' ? '.pdf' : '.webp')
    await this.prisma.user.upsert({ where: { id: ownerId }, create: { id: ownerId }, update: {} })
    await this.prisma.storedAsset.create({ data: { id, ownerId, kind, path, bytes: bytes.length } })
    const { error } = await this.bucket(kind).upload(path, bytes, { contentType, upsert: false, cacheControl: '0' })
    if (error) {
      const failure = new StorageUploadException(kind, error)
      this.logger.warn(failure.message)
      throw failure
    }
    await this.prisma.storedAsset.update({ where: { id }, data: { ready: true } })
    return { id, width, height }
  }

  async owned(ownerId: string, id: string, kind?: AssetKind) {
    const asset = await this.prisma.storedAsset.findFirst({ where: { id, ownerId, ready: true, ...(kind && { kind }) } })
    if (!asset) throw new NotFoundException('Archivo no encontrado.')
    return asset
  }

  private fileAccess(ownerId: string) {
    const encounter = { members: { some: { userId: ownerId } } }
    return { ready: true, OR: [
      { ownerId }, { maps: { some: { encounters: { some: encounter } } } },
      { tokens: { some: { encounter } } }, { character: { some: { tokens: { some: { encounter } } } } },
    ] }
  }

  async sign(ownerId: string, id: string) {
    const asset = await this.prisma.storedAsset.findFirst({ where: { id, ...this.fileAccess(ownerId) } })
    if (!asset) throw new NotFoundException('Archivo no encontrado.')
    const { data, error } = await this.bucket(asset.kind).createSignedUrl(asset.path, 120)
    if (error || !data) throw new ServiceUnavailableException('No se pudo abrir el archivo.')
    return { url: data.signedUrl }
  }

  async signPortraits(ownerId: string, ids: string[]) {
    const assets = await this.prisma.storedAsset.findMany({
      where: { id: { in: ids }, kind: 'PORTRAIT', ...this.fileAccess(ownerId) },
      select: { id: true, path: true },
    })
    if (assets.length === 0) return { urls: {} }

    const { data, error } = await this.bucket('PORTRAIT').createSignedUrls(assets.map(asset => asset.path), 120)
    if (error || !data) throw new ServiceUnavailableException('No se pudieron abrir las imágenes.')

    const byPath = new Map(data.map(item => [item.path, item.error ? null : item.signedUrl]))
    return { urls: Object.fromEntries(assets.flatMap(({ id, path }) => {
      const url = byPath.get(path)
      return url ? [[id, url]] : []
    })) }
  }

  async read(ownerId: string, id: string) {
    const asset = await this.owned(ownerId, id, 'PDF')
    const { data, error } = await this.bucket(asset.kind).download(asset.path)
    if (error || !data) throw new ServiceUnavailableException('No se pudo recuperar el PDF.')
    return new Uint8Array(await data.arrayBuffer())
  }

  async usage(ownerId: string) {
    if (!env().APP_ADMIN_USER_IDS.includes(ownerId)) throw new ForbiddenException('Acceso reservado al administrador.')
    const grouped = await this.prisma.storedAsset.groupBy({ by: ['kind'], _sum: { bytes: true }, _count: { _all: true } })
    return {
      buckets: grouped.map((entry) => ({ kind: entry.kind, bytes: entry._sum.bytes ?? 0, count: entry._count._all })),
      bytes: grouped.reduce((total, entry) => total + (entry._sum.bytes ?? 0), 0),
    }
  }

  private async cleanup() {
    if (this.cleaning) return
    this.cleaning = true
    try {
      const unlinked = { character: { none: {} }, sheets: { none: {} }, maps: { none: {} }, tokens: { none: {} } }
      const candidates = await this.prisma.storedAsset.findMany({
        where: { ...unlinked, updatedAt: { lt: new Date(Date.now() - 24 * 3600_000) } },
        orderBy: { updatedAt: 'asc' },
        take: 30,
      })
      for (const asset of candidates) {
        const marked = await this.prisma.storedAsset.updateMany({
          where: { id: asset.id, updatedAt: asset.updatedAt, ...unlinked },
          data: { ready: false },
        })
        if (!marked.count) continue
        const { error } = await this.bucket(asset.kind).remove([asset.path])
        if (!error) await this.prisma.storedAsset.deleteMany({ where: { id: asset.id, ready: false, ...unlinked } })
      }
    } catch {
      this.logger.warn('Quedaron archivos pendientes de limpieza. Se reintentará.')
    } finally {
      this.cleaning = false
    }
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
