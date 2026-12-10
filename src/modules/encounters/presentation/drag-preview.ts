import { Injectable, OnModuleDestroy } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { z } from 'zod'
import { canControlToken, type TokenControl } from '../domain/encounter'

const coordinate = z.number().finite().min(-1_000_000).max(1_000_000)
const update = z.union([
  z.object({ type: z.literal('move'), tokenId: z.uuid(), x: coordinate, y: coordinate }),
  z.object({ type: z.literal('drop'), tokenId: z.uuid(), dropId: z.uuid(), x: coordinate, y: coordinate }),
  z.object({ type: z.literal('rollback'), tokenId: z.uuid(), dropId: z.uuid() }),
  z.object({ type: z.literal('end'), tokenId: z.uuid() }),
  z.object({ type: z.literal('pin'), x: coordinate, y: coordinate }),
])
const admission = z.object({ ticket: z.uuid() })
type ValidateDrop = (destination: { id: string; x: number; y: number }) => Promise<boolean>
type Room = { sockets: Set<WebSocket>; tickets: number; revision: number; tokens: Map<string, TokenControl> }
type Ticket = { encounterId: string; expires: number; actorId: string; isDm: boolean; validateDrop: ValidateDrop }

@Injectable()
export class DragPreview implements OnModuleDestroy {
  private readonly tickets = new Map<string, Ticket>()
  private readonly rooms = new Map<string, Room>()
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: 512 })
  private heartbeat?: NodeJS.Timeout

  issue(encounterId: string, actorId: string, isDm: boolean, revision: number, tokens: TokenControl[], validateDrop: ValidateDrop) {
    const room = this.rooms.get(encounterId) ?? { sockets: new Set<WebSocket>(), tickets: 0, revision: -1, tokens: new Map<string, TokenControl>() }
    this.rooms.set(encounterId, room)
    this.refreshTokens(encounterId, revision, tokens)
    room.tickets++
    const ticket = randomUUID()
    this.tickets.set(ticket, { encounterId, expires: Date.now() + 15_000, actorId, isDm, validateDrop })
    return { ticket }
  }

  refreshTokens(encounterId: string, revision: number, tokens: TokenControl[]) {
    const room = this.rooms.get(encounterId)
    if (!room || room.revision > revision) return
    room.revision = revision
    room.tokens = new Map(tokens.map(token => [token.id, token]))
  }

  closeRoom(encounterId: string) {
    for (const socket of this.rooms.get(encounterId)?.sockets ?? []) socket.close(1008)
    for (const [key, ticket] of this.tickets) if (ticket.encounterId === encounterId) this.tickets.delete(key)
    this.rooms.delete(encounterId)
  }

  private cleanRoom(encounterId: string, room: Room) {
    if (!room.tickets && !room.sockets.size && this.rooms.get(encounterId) === room) this.rooms.delete(encounterId)
  }

  attach(http: Server, allowedOrigin: string) {
    http.on('upgrade', (request, socket, head) => {
      if (request.url !== '/encounters/drag-preview' || request.headers.origin !== allowedOrigin) {
        socket.destroy()
        return
      }
      this.server.handleUpgrade(request, socket, head, client => this.accept(client))
    })
    this.heartbeat = setInterval(() => {
      for (const [key, ticket] of this.tickets) {
        if (ticket.expires > Date.now()) continue
        this.tickets.delete(key)
        const room = this.rooms.get(ticket.encounterId)
        if (room) {
          room.tickets--
          this.cleanRoom(ticket.encounterId, room)
        }
      }
      for (const socket of this.server.clients) {
        if (socket.readyState === WebSocket.OPEN) socket.ping()
      }
    }, 15_000)
    this.heartbeat.unref()
  }

  private accept(socket: WebSocket) {
    const sender = randomUUID()
    let joined: Ticket | undefined
    let room: Room | undefined
    let activeToken: string | undefined
    const pendingDrops = new Map<string, string>()
    let lastMove = 0
    let lastPin = 0
    let lastPong = Date.now()

    const broadcast = (event: object) => {
      const message = JSON.stringify({ ...event, sender })
      for (const peer of room?.sockets ?? []) {
        if (peer !== socket && peer.readyState === WebSocket.OPEN && peer.bufferedAmount < 16_384) peer.send(message)
      }
    }

    const admissionTimeout = setTimeout(() => socket.close(1008), 5000)
    const lifetime = setTimeout(() => socket.close(1000), 5 * 60_000)
    const liveness = setInterval(() => {
      if (Date.now() - lastPong > 35_000) socket.terminate()
    }, 15_000)

    socket.on('pong', () => { lastPong = Date.now() })
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      clearTimeout(admissionTimeout)
      clearTimeout(lifetime)
      clearInterval(liveness)
      if (!room || !joined) return
      if (activeToken) broadcast({ type: 'end', tokenId: activeToken })
      room.sockets.delete(socket)
      this.cleanRoom(joined.encounterId, room)
    })
    socket.on('message', (raw, binary) => {
      let data: unknown
      try { if (!binary) data = JSON.parse(raw.toString()) } catch { return }
      if (!joined) {
        const request = admission.safeParse(data)
        const ticket = request.success ? this.tickets.get(request.data.ticket) : undefined
        const available = ticket && this.rooms.get(ticket.encounterId)
        if (!request.success || !ticket || !available || ticket.expires <= Date.now()) {
          socket.close(1008)
          return
        }
        this.tickets.delete(request.data.ticket)
        clearTimeout(admissionTimeout)
        joined = ticket
        room = available
        room.tickets--
        room.sockets.add(socket)
        socket.send(JSON.stringify({ type: 'ready' }))
        return
      }
      const frame = update.safeParse(data)
      if (!frame.success) return
      const event = frame.data
      if (event.type === 'pin') {
        const now = Date.now()
        if (now - lastPin < 250) return
        lastPin = now
        broadcast(event)
        return
      }
      const token = room?.tokens.get(event.tokenId)
      if ((event.type === 'move' || event.type === 'drop') &&
          (!token || !canControlToken(token, joined.actorId, joined.isDm))) return
      if (event.type === 'rollback') {
        if (pendingDrops.get(event.tokenId) === event.dropId) {
          pendingDrops.delete(event.tokenId)
          broadcast({ type: 'end', tokenId: event.tokenId })
        }
        broadcast(event)
        return
      }
      if (event.type === 'drop') {
        if (activeToken === event.tokenId) activeToken = undefined
        if (pendingDrops.size >= 150 && !pendingDrops.has(event.tokenId)) return
        pendingDrops.set(event.tokenId, event.dropId)
        void joined.validateDrop({ id: event.tokenId, x: event.x, y: event.y }).catch(() => false).then(valid => {
          if (socket.readyState !== WebSocket.OPEN || pendingDrops.get(event.tokenId) !== event.dropId) return
          pendingDrops.delete(event.tokenId)
          broadcast(valid ? event : { type: 'end', tokenId: event.tokenId })
        })
        return
      } else if (event.type === 'end') {
        if (activeToken !== event.tokenId) return
        activeToken = undefined
      } else {
        const now = Date.now()
        if (now - lastMove < 80) return
        lastMove = now
        pendingDrops.delete(event.tokenId)
        if (activeToken && activeToken !== event.tokenId) broadcast({ type: 'end', tokenId: activeToken })
        activeToken = event.tokenId
      }
      broadcast(event)
    })
  }

  onModuleDestroy() {
    clearInterval(this.heartbeat)
    for (const socket of this.server.clients) socket.terminate()
    this.server.close()
  }
}
