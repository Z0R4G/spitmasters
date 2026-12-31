import express from 'express'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { Server } from 'socket.io'

type Team = 'red' | 'blue'
type Player = { id: string; name: string; team: Team; x: number; y: number; angle: number; hits: number; respawnAt?: number }
type Room = { players: Map<string, Player>; score: Record<Team, number>; winner?: Team }

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, { cors: { origin: '*' } })
const rooms = new Map<string, Room>()
const port = Number(process.env.PORT) || 3001
const RESPAWN_DELAY_MS = 3000
const FIELD_X = 1120
const FIELD_Y = 720
const ARENA_OBSTACLES = [
  { x: 230, y: 150, radius: 33 },
  { x: 320, y: 290, radius: 33 },
  { x: 210, y: 560, radius: 33 },
  { x: 420, y: 620, radius: 33 },
  { x: 450, y: 120, radius: 33 },
  { x: 670, y: 120, radius: 33 },
  { x: 700, y: 620, radius: 33 },
  { x: 910, y: 560, radius: 33 },
  { x: 800, y: 290, radius: 33 },
  { x: 890, y: 150, radius: 33 }
]
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

app.use(express.static(path.join(projectRoot, 'dist')))
app.get('/health', (_request, response) => response.json({ ok: true, rooms: rooms.size }))
app.use((_request, response) => response.sendFile(path.join(projectRoot, 'dist', 'index.html')))

function roomState(room: Room) {
  return { players: [...room.players.values()], score: room.score, winner: room.winner }
}

function broadcastRoom(roomCode: string, room: Room) {
  io.to(roomCode).emit('room:state', roomState(room))
}

function shotHitsObstacle(startX: number, startY: number, endX: number, endY: number) {
  const dx = endX - startX
  const dy = endY - startY
  const lengthSquared = dx * dx + dy * dy || 1
  return ARENA_OBSTACLES.some((obstacle) => {
    const projection = Math.max(0, Math.min(1, ((obstacle.x - startX) * dx + (obstacle.y - startY) * dy) / lengthSquared))
    const closestX = startX + projection * dx
    const closestY = startY + projection * dy
    return Math.hypot(obstacle.x - closestX, obstacle.y - closestY) < obstacle.radius + 6
  })
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
}

function playerCanOccupy(x: number, y: number) {
  if (x < 56 || x > FIELD_X - 56 || y < 56 || y > FIELD_Y - 56) return false
  return !ARENA_OBSTACLES.some((obstacle) =>
    Math.hypot(x - obstacle.x, y - obstacle.y) < obstacle.radius + 21
  )
}

io.on('connection', (socket) => {
  socket.on('room:join', (payload: { room?: string; name?: string }) => {
    let roomCode = (payload.room || newCode()).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
    if (!roomCode) return socket.emit('room:error', 'That room code is not valid.')
    while (!payload.room && rooms.has(roomCode)) roomCode = newCode()
    let room = rooms.get(roomCode)
    if (!room) {
      room = { players: new Map(), score: { red: 0, blue: 0 } }
      rooms.set(roomCode, room)
    }
    if (room.players.size >= 6) return socket.emit('room:error', 'This room is full. Try another playground.')
    const reds = [...room.players.values()].filter((player) => player.team === 'red').length
    const blues = room.players.size - reds
    const team: Team = reds <= blues ? 'red' : 'blue'
    const countOnTeam = [...room.players.values()].filter((player) => player.team === team).length
    const player: Player = {
      id: socket.id,
      name: (payload.name || 'Paper Pilot').trim().slice(0, 14) || 'Paper Pilot',
      team,
      x: team === 'red' ? 130 + countOnTeam * 28 : 990 - countOnTeam * 28,
      y: 210 + countOnTeam * 150,
      angle: team === 'red' ? 0 : Math.PI,
      hits: 0,
    }
    room.players.set(socket.id, player)
    socket.join(roomCode)
    socket.data.roomCode = roomCode
    socket.emit('room:joined', { ...roomState(room), selfId: socket.id, room: roomCode })
    broadcastRoom(roomCode, room)
    io.to(roomCode).emit('match:note', `${player.name} joined the ${team} team.`)
  })

  socket.on('player:move', (input: { x: number; y: number; angle: number }) => {
    const roomCode = socket.data.roomCode as string | undefined
    const room = roomCode ? rooms.get(roomCode) : undefined
    const player = room?.players.get(socket.id)
    if (!room || !player || (player.respawnAt && player.respawnAt > Date.now()) || !Number.isFinite(input.x + input.y + input.angle)) return
    player.angle = input.angle
    const nextX = Math.max(56, Math.min(FIELD_X - 56, input.x))
    const nextY = Math.max(56, Math.min(FIELD_Y - 56, input.y))
    if (playerCanOccupy(nextX, player.y)) player.x = nextX
    if (playerCanOccupy(player.x, nextY)) player.y = nextY
    broadcastRoom(roomCode!, room)
  })

  socket.on('shot:fire', (input: { angle: number }) => {
    const roomCode = socket.data.roomCode as string | undefined
    const room = roomCode ? rooms.get(roomCode) : undefined
    const shooter = room?.players.get(socket.id)
    if (!room || room.winner || !shooter || (shooter.respawnAt && shooter.respawnAt > Date.now()) || !Number.isFinite(input.angle)) return
    io.to(roomCode!).emit('shot:fired', { id: shooter.id, x: shooter.x, y: shooter.y, angle: input.angle, team: shooter.team })
    const endX = shooter.x + Math.cos(input.angle) * 520
    const endY = shooter.y + Math.sin(input.angle) * 520
    let target: Player | undefined
    let nearest = 26
    if (!shotHitsObstacle(shooter.x, shooter.y, endX, endY)) {
      for (const candidate of room.players.values()) {
        if (candidate.team === shooter.team || (candidate.respawnAt && candidate.respawnAt > Date.now())) continue
        const dx = endX - shooter.x
        const dy = endY - shooter.y
        const lengthSquared = dx * dx + dy * dy || 1
        const projection = Math.max(0, Math.min(1, ((candidate.x - shooter.x) * dx + (candidate.y - shooter.y) * dy) / lengthSquared))
        const distance = Math.hypot(candidate.x - (shooter.x + projection * dx), candidate.y - (shooter.y + projection * dy))
        if (distance < nearest) { nearest = distance; target = candidate }
      }
    }
    if (target) {
      target.hits++
      room.score[shooter.team]++
      if (room.score[shooter.team] >= 20) {
        room.winner = shooter.team
        io.to(roomCode!).emit('match:note', `${shooter.team === 'red' ? 'Red Nose Rebels' : 'Blue Ribbon Club'} won the round 20-${room.score[shooter.team === 'red' ? 'blue' : 'red']}!`)
      }
      target.respawnAt = Date.now() + RESPAWN_DELAY_MS
      io.to(roomCode!).emit('match:death', { victimId: target.id, victimName: target.name, killerName: shooter.name, respawnAt: target.respawnAt })
      broadcastRoom(roomCode!, room)
    }
    if (room.score.red >= 20) {
      room.winner = 'red'
      io.to(roomCode!).emit('match:end', { winner: 'red' })
    } else if (room.score.blue >= 20) {
      room.winner = 'blue'
      io.to(roomCode!).emit('match:end', { winner: 'blue' })
    }
  })

  socket.on('room:rematch', () => {
    const roomCode = socket.data.roomCode as string | undefined
    const room = roomCode ? rooms.get(roomCode) : undefined
    if (!room) return
    room.score = { red: 0, blue: 0 }
    room.winner = undefined
    for (const player of room.players.values()) {
      player.respawnAt = undefined
      player.hits = 0
    }
    broadcastRoom(roomCode!, room)
    io.to(roomCode!).emit('match:restart')
  })

  socket.on('disconnect', () => {
    const roomCode = socket.data.roomCode as string | undefined
    const room = roomCode ? rooms.get(roomCode) : undefined
    if (!room) return
    const player = room.players.get(socket.id)
    room.players.delete(socket.id)
    if (room.players.size === 0) rooms.delete(roomCode!)
    else {
      broadcastRoom(roomCode!, room)
      if (player) io.to(roomCode!).emit('match:note', `${player.name} left the playground.`)
    }
  })
})

setInterval(() => {
  const now = Date.now()
  for (const [roomCode, room] of rooms) {
    let changed = false
    for (const player of room.players.values()) {
      if (!player.respawnAt || player.respawnAt > now) continue
      player.respawnAt = undefined
      const teammates = [...room.players.values()].filter((teammate) => teammate.team === player.team)
      const spawnIndex = teammates.indexOf(player)
      player.x = player.team === 'red' ? 130 + spawnIndex * 28 : 990 - spawnIndex * 28
      player.y = 210 + spawnIndex * 150
      io.to(roomCode).emit('match:respawn', { playerId: player.id, playerName: player.name })
      io.to(roomCode).emit('match:note', `${player.name} is back in the scrum.`)
      changed = true
    }
    if (changed) broadcastRoom(roomCode, room)
  }
}, 100)

httpServer.listen(port, () => console.log(`Spitballmasters server listening on http://localhost:${port}`))