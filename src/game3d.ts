import * as THREE from 'three'
import type { Socket } from 'socket.io-client'

export type Team = 'red' | 'blue'
export type PlayerState = { id: string; name: string; team: Team; x: number; y: number; angle: number; hits: number; bot?: boolean; respawnAt?: number }
export type RoomState = { players: PlayerState[]; score: Record<Team, number>; note?: string; winner?: Team }

type Shot = { mesh: THREE.Mesh; owner: string; team: Team; vx: number; vz: number; life: number }
type PlayerModel = { root: THREE.Group; aimMarker: THREE.Mesh }
type ArenaObstacle = { x: number; z: number; radius: number }

const FIELD_WIDTH = 28
const FIELD_DEPTH = 18
const FIELD_X = 1120
const FIELD_Y = 720
const SCALE = 40
const RESPAWN_DELAY_MS = 3000
const POINTS_TO_WIN = 20
const TEAM_COLORS: Record<Team, number> = { red: 0xf16b58, blue: 0x347a75 }

export class SpitballScene {
  players = new Map<string, PlayerState>()
  selfId = ''
  private readonly stage = document.getElementById('game-stage')!
  private readonly renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' })
  private readonly world = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(-14, 14, 9, -9, 0.1, 80)
  private readonly raycaster = new THREE.Raycaster()
  private readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private readonly pointer = new THREE.Vector2()
  private readonly playerModels = new Map<string, PlayerModel>()
  private readonly shots: Shot[] = []
  private readonly heldKeys = new Set<string>()
  private readonly botRoutes = new Map<string, { waypoints: { x: number; y: number }[]; nextRepath: number }>()
  private readonly obstacles: ArenaObstacle[] = []
  private readonly resizeObserver: ResizeObserver
  private score: Record<Team, number> = { red: 0, blue: 0 }
  private winner?: Team
  private mode: 'practice' | 'online' = 'practice'
  private socket?: Socket
  private aim = { x: 1, z: 0 }
  private moveTimer = 0
  private fireCooldown = 0
  private note = 'Grab a straw. Pick your mode. We\'ll keep score.'
  private previousFrame = performance.now()
  private matchActive = false

  constructor() {
    this.renderer.setPixelRatio(1)
    this.renderer.setClearColor(0xc9dfaa)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.className = 'pixel-canvas'
    this.renderer.domElement.setAttribute('aria-label', 'Three-dimensional overhead spitball arena')
    this.stage.append(this.renderer.domElement)
    this.camera.position.set(0, 24, 8)
    this.camera.lookAt(0, 0, 0)
    this.buildWorld()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.stage)
    this.resize()
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove)
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown)
    this.renderer.setAnimationLoop(this.animate)
  }

  drawArena() { this.renderer.render(this.world, this.camera) }

  setMatchActive(active: boolean) { this.matchActive = active }

  startPractice() {
    this.mode = 'practice'
    this.socket = undefined
    this.players.clear()
    this.clearShots()
    this.score = { red: 0, blue: 0 }
    this.winner = undefined
    this.matchActive = false
    this.botRoutes.clear()
    const setup: [Team, number, number][] = [['red', 130, 200], ['red', 160, 360], ['red', 130, 520], ['blue', 990, 200], ['blue', 960, 360], ['blue', 990, 520]]
    const names = ['Paper Pilot', 'Crinkle', 'Captain Fold', 'Pencil Pete', 'Mister Mucus', 'Loogie Lou']
    setup.forEach(([team, x, y], index) => {
      const id = index === 0 ? 'you' : `bot-${index}`
      this.players.set(id, { id, name: names[index], team, x, y, angle: team === 'red' ? 0 : Math.PI, hits: 0, bot: index > 0 })
    })
    this.selfId = 'you'
    this.note = 'You are Red. Make the paper fly.'
    this.drawFrame()
  }

  endMatch() {
    this.players.clear()
    this.clearShots()
    this.selfId = ''
    this.socket = undefined
    this.score = { red: 0, blue: 0 }
    this.winner = undefined
    this.botRoutes.clear()
    this.drawFrame()
  }

  startOnline(socket: Socket, state: RoomState & { selfId: string }) {
    this.mode = 'online'
    this.socket = socket
    this.selfId = state.selfId
    this.syncRoom(state)
    this.note = 'Find your angles. Your crew is connecting.'
  }

  syncRoom(state: RoomState) {
    this.score = { ...state.score }
    this.winner = state.winner
    this.players = new Map(state.players.map((player) => [player.id, { ...player }]))
    this.drawFrame()
  }

  getRoomState(): RoomState { return { players: [...this.players.values()], score: { ...this.score }, note: this.note, winner: this.winner } }

  showRemoteShot(shot: { id: string; x: number; y: number; angle: number; team: Team }) {
    if (shot.id !== this.selfId) this.addShot(shot.id, shot.x, shot.y, shot.angle, shot.team)
  }

  private readonly onKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase()
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault()
    this.heldKeys.add(key)
  }

  private readonly onKeyUp = (event: KeyboardEvent) => { this.heldKeys.delete(event.key.toLowerCase()) }

  private readonly onPointerMove = (event: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const point = this.raycaster.ray.intersectPlane(this.floorPlane, new THREE.Vector3())
    const player = this.players.get(this.selfId)
    if (!point || !player) return
    const dx = point.x - this.worldX(player.x)
    const dz = point.z - this.worldZ(player.y)
    const distance = Math.hypot(dx, dz) || 1
    this.aim = { x: dx / distance, z: dz / distance }
    player.angle = Math.atan2(dz, dx)
    this.updatePlayer(player)
  }

  private readonly onPointerDown = (event: PointerEvent) => { if (event.button === 0) this.fire() }

  private readonly animate = (now: number) => {
    const delta = Math.min((now - this.previousFrame) / 1000, 0.05)
    this.previousFrame = now
    this.update(delta)
    this.renderer.render(this.world, this.camera)
  }

  private resize() {
    const width = Math.max(1, this.stage.clientWidth)
    const height = Math.max(1, this.stage.clientHeight)
    const aspect = width / height
    const pixelWidth = Math.max(160, Math.round(width / 2))
    const pixelHeight = Math.max(100, Math.round(pixelWidth / aspect))
    this.renderer.setSize(pixelWidth, pixelHeight, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    const viewHeight = 20.5
    const viewWidth = viewHeight * aspect
    this.camera.left = -viewWidth / 2
    this.camera.right = viewWidth / 2
    this.camera.top = viewHeight / 2
    this.camera.bottom = -viewHeight / 2
    this.camera.updateProjectionMatrix()
    this.drawArena()
  }

  private buildWorld() {
    this.world.background = new THREE.Color(0xc9dfaa)
    this.world.fog = new THREE.Fog(0xc9dfaa, 32, 58)
    this.world.add(new THREE.HemisphereLight(0xfff7db, 0x58745d, 2.25))
    const sun = new THREE.DirectionalLight(0xfff2d2, 3.2)
    sun.position.set(-8, 18, 10)
    sun.castShadow = true
    sun.shadow.mapSize.set(512, 512)
    sun.shadow.camera.left = -16
    sun.shadow.camera.right = 16
    sun.shadow.camera.top = 12
    sun.shadow.camera.bottom = -12
    this.world.add(sun)

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_WIDTH, FIELD_DEPTH), this.material(0xd6e4b7))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.world.add(floor)
    this.addBox(FIELD_WIDTH, 0.16, 0.34, 0x65806a, 0, 0.05, -FIELD_DEPTH / 2 + 0.12)
    this.addBox(FIELD_WIDTH, 0.16, 0.34, 0x65806a, 0, 0.05, FIELD_DEPTH / 2 - 0.12)
    this.addBox(0.34, 0.16, FIELD_DEPTH, 0x65806a, -FIELD_WIDTH / 2 + 0.12, 0.05, 0)
    this.addBox(0.34, 0.16, FIELD_DEPTH, 0x65806a, FIELD_WIDTH / 2 - 0.12, 0.05, 0)
    this.addBox(0.035, 0.025, FIELD_DEPTH - 2, 0x8fa37a, 0, 0.025, 0)
    this.addCircle(0, 0, 2.05, 0x9bad82)

    const redZone = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.025, 7), new THREE.MeshStandardMaterial({ color: 0xe87961, transparent: true, opacity: 0.16, roughness: 1 }))
    redZone.position.set(-12.1, 0.025, 0)
    this.world.add(redZone)
    const blueZone = redZone.clone()
    blueZone.material = (redZone.material as THREE.MeshStandardMaterial).clone()
    ;(blueZone.material as THREE.MeshStandardMaterial).color.setHex(0x438d83)
    blueZone.position.x = 12.1
    this.world.add(blueZone)

    this.obstacles.push(
      { x: -8.1, z: -4.3, radius: 0.82 },
      { x: -5.2, z: -1.8, radius: 0.82 },
      { x: -7.0, z: 3.5, radius: 0.82 },
      { x: -3.7, z: 5.0, radius: 0.82 },
      { x: -1.8, z: -5.1, radius: 0.82 },
      { x: 1.8, z: -5.1, radius: 0.82 },
      { x: 3.7, z: 5.0, radius: 0.82 },
      { x: 7.0, z: 3.5, radius: 0.82 },
      { x: 5.2, z: -1.8, radius: 0.82 },
      { x: 8.1, z: -4.3, radius: 0.82 }
    )
    for (const { x, z, radius } of this.obstacles) this.addObstacle(x, z, radius)
  }

  private addObstacle(x: number, z: number, radius: number) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.52, 8), this.material(0x8fa37a))
    mesh.position.set(x, 0.26, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    this.world.add(mesh)
  }

  private addCircle(x: number, z: number, radius: number, color: number) {
    const points = Array.from({ length: 49 }, (_, index) => {
      const angle = (index / 48) * Math.PI * 2
      return new THREE.Vector3(x + Math.cos(angle) * radius, 0.03, z + Math.sin(angle) * radius)
    })
    this.world.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color })))
  }

  private addBox(width: number, height: number, depth: number, color: number, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), this.material(color))
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    this.world.add(mesh)
    return mesh
  }

  private material(color: number) { return new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, flatShading: true }) }

  private update(delta: number) {
    if (!this.matchActive) {
      this.drawFrame()
      return
    }
    this.updateRespawns()
    if (!this.selfId || !this.players.has(this.selfId)) return
    const player = this.players.get(this.selfId)!
    const canControl = this.isAlive(player)
    this.fireCooldown = Math.max(0, this.fireCooldown - delta)
    if (canControl) this.movePlayer(player, delta)
    if (this.mode === 'practice') this.updateBots(delta)
    this.updateShots(delta)
    this.moveTimer += delta
    if (this.mode === 'online' && canControl && this.moveTimer > 0.07) {
      this.moveTimer = 0
      this.socket?.emit('player:move', { x: player.x, y: player.y, angle: player.angle })
    }
    this.drawFrame()
  }

  private canOccupy(x: number, y: number) {
    if (x < 56 || x > FIELD_X - 56 || y < 56 || y > FIELD_Y - 56) return false
    const worldX = this.worldX(x)
    const worldZ = this.worldZ(y)
    return !this.obstacles.some((obstacle) =>
      Math.hypot(worldX - obstacle.x, worldZ - obstacle.z) < obstacle.radius + 0.52
    )
  }

  private movePlayerTo(player: PlayerState, x: number, y: number) {
    if (this.canOccupy(x, player.y)) player.x = x
    if (this.canOccupy(player.x, y)) player.y = y
  }

  private movePlayer(player: PlayerState, delta: number) {
    let dx = 0
    let dz = 0
    if (this.heldKeys.has('w') || this.heldKeys.has('arrowup')) dz -= 1
    if (this.heldKeys.has('s') || this.heldKeys.has('arrowdown')) dz += 1
    if (this.heldKeys.has('a') || this.heldKeys.has('arrowleft')) dx -= 1
    if (this.heldKeys.has('d') || this.heldKeys.has('arrowright')) dx += 1
    const length = Math.hypot(dx, dz) || 1
    const nextX = THREE.MathUtils.clamp(player.x + dx / length * 220 * delta, 56, FIELD_X - 56)
    const nextY = THREE.MathUtils.clamp(player.y + dz / length * 220 * delta, 56, FIELD_Y - 56)
    this.movePlayerTo(player, nextX, nextY)
    player.angle = Math.atan2(this.aim.z, this.aim.x)
  }

  private updateBots(delta: number) {
    const now = performance.now()
    for (const bot of this.players.values()) {
      if (!bot.bot || !this.isAlive(bot)) continue
      const target = [...this.players.values()]
        .filter((player) => player.team !== bot.team && this.isAlive(player))
        .sort((first, second) => Math.hypot(first.x - bot.x, first.y - bot.y) - Math.hypot(second.x - bot.x, second.y - bot.y))[0]
      if (!target) continue

      const distance = Math.hypot(target.x - bot.x, target.y - bot.y)
      bot.angle = Math.atan2(target.y - bot.y, target.x - bot.x)

      if (distance > 190) {
        let route = this.botRoutes.get(bot.id)
        if (!route || route.nextRepath <= now) {
          const waypoints = this.findBotRoute(bot, target)
          route = { waypoints, nextRepath: now + 450 }
          this.botRoutes.set(bot.id, route)
        }

        while (route.waypoints.length && Math.hypot(route.waypoints[0].x - bot.x, route.waypoints[0].y - bot.y) < 28) {
          route.waypoints.shift()
        }

        const waypoint = route.waypoints[0]
        if (waypoint) {
          const dx = waypoint.x - bot.x
          const dy = waypoint.y - bot.y
          const waypointDistance = Math.hypot(dx, dy) || 1
          bot.angle = Math.atan2(dy, dx)
          const speed = 85
          const nextX = bot.x + dx / waypointDistance * speed * delta
          const nextY = bot.y + dy / waypointDistance * speed * delta
          this.movePlayerTo(bot, nextX, nextY)
        }
      }

      if (Math.random() < delta * 0.48 && distance < 590) {
        this.addShot(bot.id, bot.x, bot.y, bot.angle, bot.team)
      }
    }
  }

  private findBotRoute(bot: PlayerState, target: PlayerState) {
    const gridSize = 40
    const cols = 26
    const rows = 16
    const originX = 80
    const originY = 80

    const toCell = (x: number, y: number) => ({
      col: THREE.MathUtils.clamp(Math.round((x - originX) / gridSize), 0, cols - 1),
      row: THREE.MathUtils.clamp(Math.round((y - originY) / gridSize), 0, rows - 1)
    })
    const start = toCell(bot.x, bot.y)
    const goal = toCell(target.x, target.y)

    const key = (col: number, row: number) => `${col},${row}`
    const walkable = (col: number, row: number) => {
      if (col < 0 || col >= cols || row < 0 || row >= rows) return false
      const x = originX + col * gridSize
      const y = originY + row * gridSize
      return this.canOccupy(x, y)
    }

    if (!walkable(goal.col, goal.row)) {
      let nearest = goal
      let nearestDistance = Infinity
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        if (!walkable(col, row)) continue
        const x = originX + col * gridSize
        const y = originY + row * gridSize
        const distance = Math.hypot(x - target.x, y - target.y)
        if (distance < nearestDistance) {
          nearestDistance = distance
          nearest = { col, row }
        }
      }
      goal.col = nearest.col
      goal.row = nearest.row
    }

    if (!walkable(start.col, start.row)) {
      return [{ x: target.x, y: target.y }]
    }

    type SearchNode = { col: number; row: number; g: number; f: number }
    const open: SearchNode[] = [{ col: start.col, row: start.row, g: 0, f: Math.hypot(start.col - goal.col, start.row - goal.row) }]
    const cameFrom = new Map<string, string>()
    const costs = new Map<string, number>([[key(start.col, start.row), 0]])
    const closed = new Set<string>()

    while (open.length) {
      open.sort((a, b) => a.f - b.f)
      const current = open.shift()!
      const currentKey = key(current.col, current.row)
      if (closed.has(currentKey)) continue
      closed.add(currentKey)

      if (current.col === goal.col && current.row === goal.row) {
        const cells: { col: number; row: number }[] = []
        let cursor = currentKey
        while (cursor) {
          const [col, row] = cursor.split(',').map(Number)
          cells.push({ col, row })
          cursor = cameFrom.get(cursor) ?? ''
        }
        cells.reverse()

        return cells.slice(1).map((cell) => ({
          x: originX + cell.col * gridSize,
          y: originY + cell.row * gridSize
        }))
      }

      for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
        const col = current.col + dc
        const row = current.row + dr
        if (!walkable(col, row)) continue
        if (dc !== 0 && dr !== 0 && (!walkable(current.col + dc, current.row) || !walkable(current.col, current.row + dr))) continue

        const nextKey = key(col, row)
        if (closed.has(nextKey)) continue
        const stepCost = dc !== 0 && dr !== 0 ? 1.414 : 1
        const nextCost = current.g + stepCost
        if (nextCost >= (costs.get(nextKey) ?? Infinity)) continue

        cameFrom.set(nextKey, currentKey)
        costs.set(nextKey, nextCost)
        const heuristic = Math.hypot(col - goal.col, row - goal.row)
        open.push({ col, row, g: nextCost, f: nextCost + heuristic })
      }
    }

    return [{ x: target.x, y: target.y }]
  }

  private fire() {
    if (!this.matchActive) return
    if (!this.selfId || this.fireCooldown > 0) return
    const player = this.players.get(this.selfId)
    if (!player || !this.isAlive(player)) return
    this.fireCooldown = 0.24
    if (this.mode === 'online') this.socket?.emit('shot:fire', { angle: player.angle })
    else this.addShot(player.id, player.x, player.y, player.angle, player.team)
  }

  private addShot(owner: string, x: number, y: number, angle: number, team: Team) {
    const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), this.material(0xfff8e7))
    mesh.position.set(this.worldX(x) + Math.cos(angle) * 0.6, 0.34, this.worldZ(y) + Math.sin(angle) * 0.6)
    mesh.castShadow = true
    this.world.add(mesh)
    this.shots.push({ mesh, owner, team, vx: Math.cos(angle) * 12, vz: Math.sin(angle) * 12, life: 1.25 })
  }

  private updateShots(delta: number) {
    for (let index = this.shots.length - 1; index >= 0; index--) {
      const shot = this.shots[index]
      shot.mesh.position.x += shot.vx * delta
      shot.mesh.position.z += shot.vz * delta
      shot.mesh.rotation.x += delta * 9
      shot.mesh.rotation.z += delta * 7
      shot.life -= delta
      const blocked = this.obstacles.some((obstacle) =>
        Math.hypot(shot.mesh.position.x - obstacle.x, shot.mesh.position.z - obstacle.z) < obstacle.radius + 0.14
      )
      if (blocked) {
        this.removeShot(index)
        continue
      }
      if (this.mode === 'practice') {
        const hit = [...this.players.values()].find((player) => player.team !== shot.team && this.isAlive(player) && Math.hypot(this.worldX(player.x) - shot.mesh.position.x, this.worldZ(player.y) - shot.mesh.position.z) < 0.55)
        if (hit) {
          hit.hits++
          if (!this.winner) this.score[shot.team]++
          if (!this.winner && this.score[shot.team] >= POINTS_TO_WIN) {
            this.winner = shot.team
            this.note = `${shot.team === 'red' ? 'Red Nose Rebels' : 'Blue Ribbon Club'} won the round 20-${this.score[shot.team === 'red' ? 'blue' : 'red']}!`
            this.matchActive = false
            window.dispatchEvent(new CustomEvent('match:round-end', { detail: { winner: shot.team, score: this.score } }))
          }
          hit.respawnAt = Date.now() + RESPAWN_DELAY_MS
          const killerName = this.players.get(shot.owner)?.name ?? 'A player'
          this.note = `${hit.name} got papered by ${killerName}.`
          window.dispatchEvent(new CustomEvent('match:death', { detail: { victimId: hit.id, victimName: hit.name, killerName, respawnAt: hit.respawnAt } }))
          this.removeShot(index)
          continue
        }
      }
      if (shot.life <= 0 || Math.abs(shot.mesh.position.x) > 14 || Math.abs(shot.mesh.position.z) > 10) this.removeShot(index)
    }
  }

  private removeShot(index: number) {
    const [shot] = this.shots.splice(index, 1)
    this.world.remove(shot.mesh)
    shot.mesh.geometry.dispose()
    ;(shot.mesh.material as THREE.Material).dispose()
  }

  private clearShots() { for (let index = this.shots.length - 1; index >= 0; index--) this.removeShot(index) }

  private drawFrame() {
    const active = new Set(this.players.keys())
    for (const [id, model] of this.playerModels) {
      if (active.has(id)) continue
      this.world.remove(model.root)
      this.playerModels.delete(id)
    }
    for (const player of this.players.values()) this.updatePlayer(player)
  }

  private updatePlayer(player: PlayerState) {
    let model = this.playerModels.get(player.id)
    if (!model) {
      model = this.createPlayer(player)
      this.playerModels.set(player.id, model)
      this.world.add(model.root)
    }
    model.root.position.set(this.worldX(player.x), 0, this.worldZ(player.y))
    model.root.rotation.y = -player.angle
    model.root.visible = this.isAlive(player)
    ;(model.root.userData.teamMaterial as THREE.MeshStandardMaterial).color.setHex(TEAM_COLORS[player.team])
    model.aimMarker.visible = player.id === this.selfId
  }

  private createPlayer(player: PlayerState): PlayerModel {
    const root = new THREE.Group()
    const teamMaterial = this.material(TEAM_COLORS[player.team])
    root.userData.teamMaterial = teamMaterial
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.1, 8), this.material(0xffe7c1))
    base.position.y = 0.12
    base.castShadow = true
    root.add(base)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 0.42, 8), teamMaterial)
    body.position.y = 0.37
    body.castShadow = true
    root.add(body)
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), this.material(0xffd8ab))
    head.position.set(0, 0.57, -0.13)
    head.castShadow = true
    root.add(head)
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.25, 0.11, 6), this.material(player.team === 'red' ? 0xf6a38b : 0x8ec1ad))
    hat.position.set(0, 0.76, -0.13)
    hat.castShadow = true
    root.add(hat)
    const straw = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.075, 0.085), this.material(0xfff8e7))
    straw.position.set(0.53, 0.73, 0.02)
    straw.castShadow = true
    root.add(straw)
    const aimMarker = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.025, 6), this.material(0x203532))
    aimMarker.position.set(0, 0.07, -0.7)
    root.add(aimMarker)
    return { root, aimMarker }
  }

  private worldX(x: number) { return (x - FIELD_X / 2) / SCALE }
  private worldZ(y: number) { return (y - FIELD_Y / 2) / SCALE }

  private isAlive(player: PlayerState) { return !player.respawnAt || player.respawnAt <= Date.now() }

  private updateRespawns() {
    const now = Date.now()
    for (const player of this.players.values()) {
      if (!player.respawnAt || player.respawnAt > now || this.mode !== 'practice') continue
      player.respawnAt = undefined
      player.x = player.team === 'red' ? 130 + Math.random() * 40 : 990 + Math.random() * 40
      player.y = 150 + Math.random() * 420
      this.note = `${player.name} is back in the scrum.`
      window.dispatchEvent(new CustomEvent('match:respawn', { detail: { playerId: player.id, playerName: player.name } }))
    }
  }
}