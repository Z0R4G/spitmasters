import { io, type Socket } from 'socket.io-client'
import './game.css'
import { SpitballScene, type RoomState } from './game3d.ts'

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <header class="topbar">
    <a class="brand" href="#" aria-label="Spitballmasters home"><span class="brand-mark"><i></i><i></i><i></i></span><span>SPITBALL<span class="brand-light">MASTERS</span></span></a>
    <div class="topbar-right"><span class="season-label">HOMEROOM LEAGUE <b>04</b></span><span class="connection" id="connection"><i></i><span>OFFLINE</span></span></div>
  </header>
  <section class="main-menu" id="main-menu" aria-label="Main menu">
    <div class="menu-copy">
      <span class="eyebrow">AFTER-SCHOOL LEAGUE · SEASON 04</span>
      <h1 class="menu-title">SPITBALL<br><em>MASTERS</em></h1>
      <p class="menu-intro">Three on three. One straw. The last word belongs to the back row.</p>
      <div class="menu-stats><span><b>3v3</b> TEAM MATCH</span><span><b>01</b> LUNCH BELL</span><span><b>0</b> REAL GUNS</span></div>
    </div>
    <div class="menu-actions">
      <div class="menu-choice" id="menu-choice">
        <span class="eyebrow">CHOOSE YOUR GAME</span>
        <button class="menu-action" id="menu-practice"><span><small>01 / SOLO SCRIMMAGE</small><b>PRACTICE MATCH</b></span><span class="menu-arrow">↗</span></button>
        <button class="menu-action" id="menu-multiplayer"><span><small>02 / BRING YOUR CREW</small><b>MULTIPLAYER</b></span><span class="menu-arrow">↗</span></button>
      </div>
      <div class="menu-online hidden" id="menu-online-panel">
        <button class="text-back" id="menu-back">← BACK TO MODES</button>
        <span class="eyebrow">MULTIPLAYER LOBBY</span>
        <h2>Bring your crew.</h2>
        <label class="field-label" for="player-name">YOUR CALLSIGN</label>
        <input id="player-name" class="text-input" maxlength="14" value="Paper Pilot" autocomplete="nickname" />
        <button class="primary-button" id="create-room"><span>CREATE A ROOM</span><span aria-hidden="true">↗</span></button>
        <div class="join-row"><input id="room-code" class="text-input code-input" maxlength="5" placeholder="ROOM CODE" aria-label="Room code" /><button class="join-button" id="join-room">JOIN <span aria-hidden="true">→</span></button></div>
        <p class="form-message" id="form-message" aria-live="polite">Create a room or enter your crew's code.</p>
      </div>
    </div>
    <div class="menu-bottom"><span>WASD TO MOVE</span><span>AIM WITH YOUR MOUSE</span><span>FIRST TO 5 OWNS THE LUNCH TABLE</span></div>
  </section>
  <div class="game-screen hidden" id="game-screen">
    <main class="workspace">
      <aside class="left-rail">
        <div class="rail-heading"><span class="eyebrow">THE PLAYGROUND</span><span class="live-dot"></span></div>
        <h2 class="match-side-title">Back row<br><em>brawl.</em></h2>
        <p class="intro">A little paper. A lot of school spirit.</p>
        <button class="return-button" id="return-menu"><span aria-hidden="true">←</span> MAIN MENU</button>
        <div class="control-card"><span class="eyebrow">FLIGHT SCHOOL</span><div class="control-row"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>move</span></div><div class="control-row"><span class="mouse-icon">⌖</span><span>aim &amp; click to fire</span></div></div>
        <div class="rail-footer"><span>ISSUED BY THE</span><b>HOMEROOM ATHLETIC DEPT.</b></div>
      </aside>
      <section class="match-column" aria-label="Game arena">
        <div class="match-header"><div><span class="eyebrow">LIVE MATCH</span><strong id="match-title">SCRIMMAGE 01</strong></div><div class="match-header-actions"><div class="match-status"><span class="status-pip"></span><span id="match-status">READY WHEN YOU ARE</span></div><button class="options-button" id="options-button" type="button">OPTIONS</button></div></div>
        <div class="arena-frame"><div class="arena-topline"><span>ROOM <b id="display-room">LOCAL</b></span><span>ROUND <b>01</b></span></div><div id="game-stage" class="game-stage"></div><div class="arena-botline"><span><i class="team-swatch coral"></i> RED NOSE REBELS</span><span><i class="team-swatch teal"></i> BLUE RIBBON CLUB</span></div><div class="start-overlay" id="start-overlay"><div class="overlay-stamp">THE BATTLE<br>OF THE BACK ROW</div><p id="countdown-title">MATCH STARTING</p><strong class="countdown-number" id="countdown-number">3</strong><span id="countdown-caption">THE BELL IS ABOUT TO RING</span></div><div class="respawn-overlay hidden" id="respawn-overlay" aria-live="assertive"><span class="respawn-kicker">PAPER PELLET HIT</span><strong id="death-title">YOU GOT PAPERED</strong><span class="respawn-count">BACK IN <b id="respawn-countdown">3</b></span><small>GET READY TO REJOIN THE SCRUM</small></div></div>
        <div class="match-foot"><span><b>FIRST TO 20</b> wins the lunch table</span><span>3 SECOND RESPAWN</span></div>
      </section>
      <aside class="right-rail">
        <div class="scoreboard-heading"><span class="eyebrow">THE SCOREBOARD</span><span class="score-round">BEST OF 5</span></div>
        <div class="score-strip"><div class="team-score red-score"><span>RED NOSE</span><b id="red-score">00</b></div><span class="score-divider">:</span><div class="team-score blue-score"><span>BLUE RIBBON</span><b id="blue-score">00</b></div></div>
        <div class="roster-title"><span>ROSTER</span><span id="player-count">0 / 6</span></div><div class="roster-list" id="roster-list"><div class="empty-roster">Your team will<br>show up here.</div></div>
        <div class="match-log"><div class="roster-title"><span>FIELD NOTES</span><span class="log-mark">✳</span></div><p id="field-note">Grab a straw. Pick your side.</p></div>
        <div class="right-footer"><span class="sticker">NO SPIT<br>ON THE<br>FLOOR</span><span>KEEP IT<br><b>IN THE FIELD.</b></span></div>
      </aside>
    </main>
    <div class="options-panel hidden" id="options-panel" role="dialog" aria-modal="true" aria-labelledby="options-title">
      <div class="options-card">
        <div class="options-heading"><div><span class="eyebrow">PAUSED</span><h2 id="options-title">MATCH OPTIONS</h2></div><button class="options-close" id="options-close" type="button" aria-label="Close options">×</button></div>
        <div class="option-controls"><span class="eyebrow">CONTROL SCHEME</span><div class="control-row"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>Move</span></div><div class="control-row"><kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd><span>Move</span></div><div class="control-row"><span class="mouse-icon">⌖</span><span>Aim</span></div><div class="control-row"><kbd>MOUSE 1</kbd><span>Fire spitball</span></div></div>
        <button class="options-menu-button" id="options-return-menu" type="button"><span>←</span> BACK TO MAIN MENU</button>
      </div>
    </div>
    <div class="round-end-overlay hidden" id="round-end-overlay" role="dialog" aria-modal="true" aria-labelledby="round-end-title">
      <div class="round-end-card"><span class="eyebrow">FINAL WHISTLE</span><h2 id="round-end-title">MATCH ENDED</h2><p id="round-end-score">20 - 0</p><small id="round-end-team">RED NOSE REBELS</small><strong class="round-end-question">RESET THE ROUND?</strong><div class="round-end-actions"><button id="rematch-button" type="button">YES — RESET ROUND</button><button id="round-main-menu" type="button">NO — MAIN MENU</button></div></div>
    </div>
    <footer class="page-footer"><span>BUILT FOR THE BACK ROW</span><span>NO ACTUAL PAPER WAS WASTED</span><span>© SPITBALLMASTERS CLUB</span></footer>
  </div>
`

const scene = new SpitballScene()
const socket: Socket = io({ autoConnect: false })
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const mainMenu = byId<HTMLElement>('main-menu')
const gameScreen = byId<HTMLElement>('game-screen')
const menuChoice = byId<HTMLElement>('menu-choice')
const menuOnlinePanel = byId<HTMLElement>('menu-online-panel')
const startOverlay = byId<HTMLElement>('start-overlay')
const formMessage = byId<HTMLElement>('form-message')
const respawnOverlay = byId<HTMLElement>('respawn-overlay')

function openGameScreen() {
  mainMenu.classList.add('hidden')
  gameScreen.classList.remove('hidden')
}

byId<HTMLButtonElement>('menu-practice').addEventListener('click', () => {
  currentMatchMode = 'practice'
  socket.disconnect()
  scene.startPractice()
  openGameScreen()
  enterFullscreen()
  startMatchCountdown()
  startOverlay.classList.add('hidden')
  byId<HTMLElement>('match-status').textContent = 'PRE-MATCH COUNTDOWN'
  byId<HTMLElement>('display-room').textContent = 'LOCAL'
  byId<HTMLElement>('match-title').textContent = 'SCRIMMAGE 01'
  updateHud(scene.getRoomState())
  queueMicrotask(() => startOverlay.classList.remove('hidden'))
})
byId<HTMLButtonElement>('menu-multiplayer').addEventListener('click', () => {
  menuChoice.classList.add('hidden')
  menuOnlinePanel.classList.remove('hidden')
})
byId<HTMLButtonElement>('menu-back').addEventListener('click', () => {
  menuOnlinePanel.classList.add('hidden')
  menuChoice.classList.remove('hidden')
})
byId<HTMLButtonElement>('return-menu').addEventListener('click', () => {
  if (countdownTimer) window.clearInterval(countdownTimer)
  countdownTimer = undefined
  scene.setMatchActive(false)
  byId<HTMLElement>('options-panel').classList.add('hidden')
  byId<HTMLElement>('round-end-overlay').classList.add('hidden')
  if (document.fullscreenElement) document.exitFullscreen?.()
  socket.disconnect()
  gameScreen.classList.add('hidden')
  mainMenu.classList.remove('hidden')
  menuOnlinePanel.classList.add('hidden')
  menuChoice.classList.remove('hidden')
  startOverlay.classList.remove('hidden')
})

function connectToRoom(roomCode: string) {
  const name = byId<HTMLInputElement>('player-name').value.trim() || 'Paper Pilot'
  formMessage.textContent = 'Connecting to the playground...'
  socket.disconnect()
  socket.connect()
  socket.once('connect', () => socket.emit('room:join', { room: roomCode, name }))
}

byId<HTMLButtonElement>('create-room').addEventListener('click', () => connectToRoom(''))
byId<HTMLButtonElement>('join-room').addEventListener('click', () => {
  const code = byId<HTMLInputElement>('room-code').value.trim().toUpperCase()
  if (!code) {
    formMessage.textContent = 'Add a room code first.'
    return
  }
  connectToRoom(code)
})

socket.on('connect', () => {
  byId<HTMLElement>('connection').classList.add('online')
  byId<HTMLElement>('connection').querySelector('span')!.textContent = 'CONNECTED'
})
socket.on('disconnect', () => {
  byId<HTMLElement>('connection').classList.remove('online')
  byId<HTMLElement>('connection').querySelector('span')!.textContent = 'OFFLINE'
})
socket.on('room:error', (message: string) => {
  formMessage.textContent = message
  socket.disconnect()
})
socket.on('room:joined', (state: RoomState & { selfId: string; room: string }) => {
  currentMatchMode = 'online'
  scene.startOnline(socket, state)
  openGameScreen()
  enterFullscreen()
  startMatchCountdown()
  formMessage.textContent = `Room ${state.room} is ready. Share the code with your crew.`
  byId<HTMLElement>('match-status').textContent = 'WAITING FOR YOUR CREW'
  byId<HTMLElement>('display-room').textContent = state.room
  byId<HTMLElement>('match-title').textContent = `ROOM ${state.room}`
  updateHud(state)
})
socket.on('room:state', (state: RoomState) => {
  scene.syncRoom(state)
  updateHud(state)
  byId<HTMLElement>('match-status').textContent = countdownTimer ? 'PRE-MATCH COUNTDOWN' : (state.players.length === 6 ? 'FULL COURT SCRIMMAGE' : 'WAITING FOR YOUR CREW')
})
socket.on('shot:fired', (shot: { id: string; x: number; y: number; angle: number; team: 'red' | 'blue' }) => scene.showRemoteShot(shot))
socket.on('match:note', (note: string) => byId<HTMLElement>('field-note').textContent = note)
socket.on('match:death', (detail: { victimId: string; victimName: string; killerName: string; respawnAt: number }) => {
  window.dispatchEvent(new CustomEvent('match:death', { detail }))
})
socket.on('match:respawn', (detail: { playerId: string; playerName: string }) => {
  window.dispatchEvent(new CustomEvent('match:respawn', { detail }))
})
socket.on('match:end', (detail: { winner: 'red' | 'blue' }) => {
  const state = scene.getRoomState()
  showRoundEnd(detail.winner, state.score)
})
socket.on('match:restart', () => {
  byId<HTMLElement>('round-end-overlay').classList.add('hidden')
  openGameScreen()
  startMatchCountdown()
})

window.addEventListener('match:death', (event) => {
  const detail = (event as CustomEvent<{ victimId: string; victimName: string; killerName: string }>).detail
  byId<HTMLElement>('field-note').textContent = `${detail.victimName} got papered by ${detail.killerName}.`
  if (detail.victimId === scene.selfId) byId<HTMLElement>('death-title').textContent = 'YOU GOT PAPERED'
  updateHud(scene.getRoomState())
})
window.addEventListener('match:respawn', (event) => {
  const detail = (event as CustomEvent<{ playerName: string }>).detail
  byId<HTMLElement>('field-note').textContent = `${detail.playerName} is back in the scrum.`
  updateHud(scene.getRoomState())
})
window.addEventListener('match:end', (event) => {
  const detail = (event as CustomEvent<{ winner: 'red' | 'blue'; score: Record<'red' | 'blue', number> }>).detail
  showRoundEnd(detail.winner, detail.score)
})

window.setInterval(() => {
  const self = scene.players.get(scene.selfId)
  const secondsLeft = self?.respawnAt ? Math.ceil((self.respawnAt - Date.now()) / 1000) : 0
  respawnOverlay.classList.toggle('hidden', secondsLeft <= 0)
  if (secondsLeft > 0) byId<HTMLElement>('respawn-countdown').textContent = String(secondsLeft)
}, 100)

function updateHud(state: RoomState) {
  byId<HTMLElement>('red-score').textContent = String(state.score.red).padStart(2, '0')
  byId<HTMLElement>('blue-score').textContent = String(state.score.blue).padStart(2, '0')
  byId<HTMLElement>('player-count').textContent = `${state.players.length} / 6`
  if (state.note) byId<HTMLElement>('field-note').textContent = state.note
  if (state.winner) {
    byId<HTMLElement>('match-status').textContent = `${state.winner === 'red' ? 'RED NOSE REBELS' : 'BLUE RIBBON CLUB'} WON`
  }
  byId<HTMLElement>('roster-list').innerHTML = state.players.length ? state.players.map((player) => `
    <div class="roster-player ${player.team === 'red' ? 'red-player' : 'blue-player'}"><i></i><span>${escapeHtml(player.name)}${player.id === scene.selfId ? ' <b>(YOU)</b>' : ''}</span><strong>${player.hits}</strong></div>`).join('') : '<div class="empty-roster">Your team will<br>show up here.</div>'
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}

window.addEventListener('beforeunload', () => socket.disconnect())

let currentMatchMode: 'practice' | 'online' = 'practice'
let countdownTimer: number | undefined

function showRoundEnd(winner: 'red' | 'blue', score: Record<'red' | 'blue', number>) {
  scene.setMatchActive(false)
  const redWon = winner === 'red'
  byId<HTMLElement>('round-end-title').textContent = 'MATCH ENDED'
  byId<HTMLElement>('round-end-score').textContent = `${score.red} - ${score.blue}`
  byId<HTMLElement>('round-end-team').textContent = redWon ? 'RED NOSE REBELS' : 'BLUE RIBBON CLUB'
  byId<HTMLElement>('round-end-overlay').classList.remove('hidden')
  byId<HTMLElement>('match-status').textContent = 'MATCH ENDED'
}

window.addEventListener('match:end', (event) => {
  const detail = (event as CustomEvent<{ winner: 'red' | 'blue'; score: Record<'red' | 'blue', number> }>).detail
  showRoundEnd(detail.winner, detail.score)
})

socket.on('match:end', (detail: { winner: 'red' | 'blue' }) => {
  const state = scene.getRoomState()
  showRoundEnd(detail.winner, state.score)
})

socket.on('match:restart', () => {
  byId<HTMLElement>('round-end-overlay').classList.add('hidden')
  openGameScreen()
  startMatchCountdown()
})

byId<HTMLButtonElement>('rematch-button').addEventListener('click', () => {
  byId<HTMLElement>('round-end-overlay').classList.add('hidden')
  if (currentMatchMode === 'practice') {
    scene.startPractice()
    openGameScreen()
    updateHud(scene.getRoomState())
    startMatchCountdown()
  } else {
    socket.emit('room:rematch')
  }
})
byId<HTMLButtonElement>('round-main-menu').addEventListener('click', () => byId<HTMLButtonElement>('return-menu').click())

function enterFullscreen() {
  if (document.fullscreenElement) return
  document.documentElement.requestFullscreen?.().catch(() => undefined)
}

function startMatchCountdown() {
  if (countdownTimer) window.clearInterval(countdownTimer)
  scene.setMatchActive(false)
  startOverlay.classList.remove('hidden')
  byId<HTMLElement>('countdown-title').textContent = 'MATCH STARTING'
  byId<HTMLElement>('countdown-caption').textContent = 'THE BELL IS ABOUT TO RING'
  let seconds = 3
  byId<HTMLElement>('countdown-number').textContent = String(seconds)
  countdownTimer = window.setInterval(() => {
    seconds--
    if (seconds > 0) {
      byId<HTMLElement>('countdown-number').textContent = String(seconds)
      return
    }
    window.clearInterval(countdownTimer)
    countdownTimer = undefined
    byId<HTMLElement>('countdown-title').textContent = 'GO!'
    byId<HTMLElement>('countdown-number').textContent = '✳'
    byId<HTMLElement>('countdown-caption').textContent = 'MAKE THE PAPER FLY'
    window.setTimeout(() => {
      startOverlay.classList.add('hidden')
      scene.setMatchActive(true)
      byId<HTMLElement>('match-status').textContent = 'MATCH IN PROGRESS'
    }, 500)
  }, 1000)
}

function closeOptions() {
  byId<HTMLElement>('options-panel').classList.add('hidden')
  scene.setMatchActive(true)
}

byId<HTMLButtonElement>('options-button').addEventListener('click', () => {
  scene.setMatchActive(false)
  byId<HTMLElement>('options-panel').classList.remove('hidden')
})
byId<HTMLButtonElement>('options-close').addEventListener('click', closeOptions)
byId<HTMLButtonElement>('options-return-menu').addEventListener('click', () => byId<HTMLButtonElement>('return-menu').click())