import { stickers, stickerLabels, gestures, gestureLabel, gestureMenu } from './roster.mjs'
import { EventEmitter } from 'node:events'
import { tableEvents } from './events.mjs'

export const ONLINE = 'https://hk.aicq.icu/gaogao/'
export const servers = {online: ONLINE}
export function gameURL(server='online') {
  if (server==='online') return ONLINE
  if(typeof server!=='string'||server.length>2048||!/^(http|https):\/\/[^/]/i.test(server)||/[\s\\?#@]/.test(server)) throw Error('请填写完整的游戏服务器网址，不能包含密码、查询参数或片段')
  let url
  try { url=new URL(server) } catch { throw Error('游戏服务器网址无效') }
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  if (url.username||url.password||!(url.protocol==='https:'||local&&url.protocol==='http:')) throw Error('游戏服必须使用 HTTPS，仅本机回环地址可以使用 HTTP')
  return url.href.replace(/\/+$/,'')+'/'
}
export { stickers }

export function parseRoom(input, base) {
  let code = String(input || '').trim(), inviteKey
  if (code.includes('?')) {
    const url = new URL(code, base)
    if (url.origin+url.pathname !== base || url.username || url.password) throw Error('邀请链接与当前游戏服务器不一致')
    code = url.searchParams.get('room') || ''
    inviteKey = new URLSearchParams(url.hash.slice(1)).get('key') || undefined
  }
  if (!/^[a-z0-9]{6}$/i.test(code) || (inviteKey && !/^[a-z0-9_-]{1,128}$/i.test(inviteKey))) {
    throw Error('请输入 6 位房间号或有效的邀请链接')
  }
  return { code: code.toUpperCase(), inviteKey }
}

async function api(base, path, cookie, body) {
  base=gameURL(base)
  const response = await fetch(base + 'api/' + path, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { Origin: new URL(base).origin, 'Content-Type':'application/json', ...(cookie && { Cookie:cookie }) },
    body: JSON.stringify(body)
  }).catch(() => { throw Error('无法连接游戏服务器，请检查网络和所选服务器') })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message=response.status===429?'请求过于频繁，请稍后再试':path==='login'?'登录失败，请检查服务器、账号和密码':'游戏服务异常'
    throw Object.assign(Error(message+' ('+response.status+')'),{status:response.status})
  }
  return { data, cookie:response.headers.get('set-cookie')?.split(';')[0] }
}

export async function login(base, name, password) {
  const { data, cookie } = await api(base, 'login', '', { name, password })
  if (!cookie || !data.id) throw Error('登录未返回有效会话')
  return { user:data, cookie }
}
export const logout = (base, cookie) => api(base, 'logout', cookie, {})

export class Game extends EventEmitter {
  constructor(base, cookie) {
    super()
    this.base = gameURL(base)
    this.cookie = cookie
    this.room = null
    this.noVoice = null
    this.status = 'connecting'
    this.chats = []
    this.table = []
    this.messageNumber = 0
    this.nextGesture = 0
    this.invites = new Map()
    this.attempt = 0
    this.offset = 0
  }
  get me() { return this.room?.players.find(p => p.id === this.user.id) }
  now() { return Date.now() + this.offset }
  async connect() {
    if (this.closed) return
    this.retryAt = 0
    const [{ data },release] = await Promise.all([
      api(this.base,'bootstrap',this.cookie),api(this.base,'version').catch(()=>null)
    ])
    if (!data.user) throw Object.assign(Error('会话已过期，请重新登录'), { status:401 })
    if (this.closed) return
    if (!data.board?.tiles?.length || !data.board.items?.length || !data.user.id ||
        (this.user && this.user.id!==data.user.id)) throw Error('游戏服务器的账号或地图信息无效')
    this.user = data.user
    this.board = data.board
    this.release = release?.data || this.release
    this.legacyBoard = { ...data.board, tiles:data.board.tiles.map(t => t.legacy ? {...t,...t.legacy} : t) }
    const ws = this.ws = new WebSocket(this.base.replace(/^http/, 'ws') + 'ws', {
      headers:{ Origin:new URL(this.base).origin, Cookie:this.cookie }
    })
    await new Promise((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer)
        reject(Error('游戏连接失败，请检查服务器或重新登录'))
      }
      const timer = setTimeout(() => { ws.close(); fail() }, 9000)
      ws.onerror = fail
      ws.onclose = fail
      ws.onopen = () => { clearTimeout(timer); resolve() }
    }).catch(err => { ws.close(); throw err })
    if (this.closed || ws !== this.ws) return ws.close()
    this.noVoice = null
    ws.onmessage = event => {
      if (this.ws !== ws || this.closed || typeof event.data !== 'string') return
      try {
        const packet=JSON.parse(event.data)
        if (!packet||typeof packet.type!=='string') return
        if (packet.type==='state' && (!/^[A-Z0-9]{6}$/.test(packet.room?.code) ||
            !Array.isArray(packet.room?.players)||packet.room.players.length>8 ||
            !packet.room.players.every(p=>typeof p?.id==='string' && typeof p.name==='string'))) return
        this.receive(packet)
      } catch { this.emit('notice','忽略格式异常的服务器消息') }
    }
    ws.onclose = event => {
      if (ws !== this.ws || this.closed) return
      this.lost(event.code === 4001)
    }
    this.lastSeen = Date.now()
    this.heartbeat = setInterval(() => {
      if (Date.now() - this.lastSeen > 20500) {
        ws.close()
        if (ws === this.ws) this.lost(false)
      } else if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type:'ping', nonce:String(Date.now()) }))
      }
    }, 5000)
    // Never advertise the old board as playable while resume is in flight.
    if (this.room) {
      this.restoring = true
      try { await this.command({ type:'resume', code:this.room.code }) }
      catch (err) {
        if (this.ws === ws && !this.closed && ws.readyState===WebSocket.OPEN) {
          this.clearRoom()
          this.emit('notice', '无法返回原房间 · ' + err.message)
        }
      } finally { this.restoring = false }
    }
    if (this.closed || this.ws !== ws || ws.readyState !== WebSocket.OPEN) return
    this.status = 'online'
    this.attempt = 0
    this.emit('update')
  }
  lost(expired) {
    this.resync = true
    clearInterval(this.heartbeat)
    clearTimeout(this.timer)
    this.retryAt = 0
    this.ws = null
    this.latency = undefined
    this.status = expired ? 'expired' : 'reconnecting'
    this.pending?.(Error('连接中断'))
    this.interaction?.(Error('连接中断'))
    if (!expired && !this.closed) {
      const delay=Math.min(8000, 700 * 2 ** this.attempt++)
      this.retryAt = Date.now()+delay
      this.timer = setTimeout(()=>this.retry(),delay)
    }
    this.emit('update')
  }
  retry() {
    if (this.closed || this.status!=='reconnecting' || !this.retryAt) return
    clearTimeout(this.timer)
    this.connect().catch(e => {
      if (!this.closed) this.lost(e.status === 401)
    })
    this.emit('update')
  }
  close() {
    this.closed = true
    clearTimeout(this.timer)
    clearInterval(this.heartbeat)
    this.pending?.(Error('连接已关闭'))
    this.interaction?.(Error('连接已关闭'))
    this.ws?.close()
    this.status = 'offline'
  }
  clearRoom() {
    this.interaction?.(Error('已离开原房间'))
    this.room = null
    this.nextGesture = 0
    this.noVoice = null
    this.chats = []
    this.table = []
    this.memory = ''
    this.emit('update')
  }
  receive(m) {
    this.lastSeen = Date.now()
    if (m.type === 'voice') return
    if (m.type === 'pong') {
      const elapsed = Date.now()-Number(m.nonce)
      if (Number.isFinite(elapsed) && elapsed>=0 && elapsed<=30000) {
        const changed = (this.latency>=400)!==(elapsed>=400)
        this.latency = elapsed
        if (changed) this.emit('quality')
      }
      return
    }
    if (m.type === 'state') {
      if (Number.isFinite(m.now)) this.offset = m.now - Date.now()
      if (this.room && this.room.code!==m.room.code) this.clearRoom()
      const events = this.resync ? [] : tableEvents(this.room,m.room,this.board)
      this.resync = false
      this.room = m.room
      // The companion never plays voice. On supported servers explicitly
      // decline it once per socket/room, including the first resumed state.
      if (this.release?.iteration>=67 && this.noVoice!==m.room.code && this.ws?.readyState===WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({type:'voiceCodec',code:m.room.code,item:'off'}))
          this.noVoice=m.room.code
        } catch { /* A reconnect renegotiates this without blocking play. */ }
      }
      this.table = [...this.table,...events].slice(-16)
      const g = m.room.game
      // Remember a multi-step challenge only as long as it remains active.
      if (g?.phase !== 'challenge') this.memory = ''
      else if (!g.card?.step || !this.memory) this.memory = g.card?.prompt || ''
      this.emit('update')
      if (events.length) this.emit('table',events)
    } else if (m.type === 'left') {
      if (m.code && m.code!==this.room?.code) return
      this.clearRoom()
      if (m.message) this.emit('notice', m.message)
    } else if (this.room && ((m.type === 'chat' && m.code === this.room.code) ||
               (m.type === 'emote' && (!m.code || m.code === this.room.code) && typeof m.item==='string' && Object.hasOwn(gestures,m.item)))) {
      const from = [...this.room.players, ...(this.room.spectators || [])].find(p => p.id === m.playerId)
      const emote = m.type === 'emote' ? m.item : undefined
      if (emote && !this.room.players.includes(from)) return
      if (emote && m.playerId===this.user.id) this.nextGesture=Date.now()+700
      const chat = { seq:++this.messageNumber, at:m.at || this.now(), name:from?.name || '观众',
        mine:m.playerId === this.user.id, host:m.playerId===this.room.hostId,
        bot:!!from?.bot || !!this.managed?.(m.playerId), emote, sticker:emote ? undefined : m.sticker, piece:from?.piece,
        text:emote ? gestureLabel(from?.piece,emote) : m.sticker ? stickerLabels(from?.piece)[m.sticker] || m.text : m.text }
      this.chats = [...this.chats.slice(-39), chat]
      this.emit('chat', chat)
    } else if (m.type === 'invitation') {
      for (const [code,invite] of this.invites) if (invite.until<=Date.now()) this.invites.delete(code)
      this.invites.set(m.code, { ...m, until:Date.now() + m.expiresAt - m.now })
    } else if (m.type === 'inviteClosed') this.invites.delete(m.code)
    else if (m.type === 'profile') this.user = m.user
    this.emit('packet', m)
  }
  // Room commands have no request IDs. The Go server serializes them per
  // socket. A hall query on the same queue marks the end of a mutation,
  // even if another seat broadcasts a new revision before our own reply.
  async command(cmd) {
    // Cosmetic broadcasts may be dropped on a slow connection. Keep their
    // acknowledgements off the gameplay queue so a reply never blocks a turn.
    const social = cmd.type==='chat' || cmd.type==='emote'
    const channel = social ? 'interaction' : 'pending'
    if (this[channel]) throw Error(social?'上一条互动正在发送':'正在等待上一条操作，请稍后再试')
    const resuming = this.restoring && cmd.type==='resume'
    const previous = resuming && this.room
    if ((!resuming && this.status !== 'online') || this.ws?.readyState !== WebSocket.OPEN) throw Error('尚未连接游戏')
    const ws = this.ws
    const direct = { hall:'hall', list:'list', chat:'chat', emote:'emote' }[cmd.type]
    return new Promise((resolve, reject) => {
      let failure
      const finish = (error, value) => {
        if (this[channel]!==finish) return
        clearTimeout(timeout)
        this.off('packet', onPacket)
        this[channel] = null
        if (!social) this.emit('ready')
        if (error) reject(error)
        else resolve(value)
      }
      const onPacket = m => {
        if (m.type === 'error' && m.request === cmd.type) {
          failure = Error(m.error)
          if (direct) finish(failure)
        } else if (m.type === (direct || 'hall')) {
          // An ordered acknowledgement alone does not make a cached board
          // safe to act on. A rejected or malformed state may have been lost.
          if (resuming && !failure && this.room===previous) {
            finish(Error('尚未收到最新局面，正在重新同步'))
            ws.close()
            if (this.ws===ws) this.lost(false)
            return
          }
          if (social && (m.playerId !== this.user.id || (m.code && m.code!==cmd.code))) return
          if (cmd.type==='emote' && m.item!==cmd.item) return
          if (cmd.type==='chat' && (cmd.sticker ? m.sticker!==cmd.sticker :
              m.sticker || m.text!==cmd.text.trim().replace(/\s+/g,' '))) return
          finish(failure, m)
        }
      }
      const timeout = setTimeout(() => {
        finish(Error(social?'未收到互动回执，请先查看聊天记录':'没有收到操作确认，正在重新同步'))
        if (!social && this.ws===ws) {
          ws.close()
          if (this.ws===ws) this.lost(false)
        }
      }, social ? 2500 : 8500)
      this[channel] = finish
      this.on('packet', onPacket)
      try {
        ws.send(JSON.stringify(cmd))
        if (!direct) ws.send('{"type":"hall"}')
      } catch { finish(Error('发送失败')) }
    })
  }
  get canGesture() {
    if (this.status!=='online' || this.pending || Date.now()<this.nextGesture) return false
    const p=this.me, r=this.room, g=r?.game
    if (!p?.online || p.auto || p.out || p.bot || !g?.phase || r.paused) return false
    if (!r.players[g.turn] || p===r.players[g.turn] || ['lobby','opening','order','auction','settle','ballot','over'].includes(g.phase)) return false
    if (g.endsAt>0 && this.now()>=g.endsAt) return false
    return gestureMenu(this).length>0
  }
  get canSticker() {
    const p = this.me, room = this.room, g = room?.game
    return !!(this.status==='online' && p && g && !room.paused && !p.out && !p.auto && p.piece >= 0 &&
      !['opening','order','over'].includes(g.phase) && Date.now() >= (this.nextSticker || 0))
  }
  async chat({ text, sticker }) {
    if (!this.room) throw Error('请先进房间')
    if (sticker) {
      if (!Object.hasOwn(stickers, sticker) || !this.canSticker) throw Error('表情需开局排序结束、在场且冷却 4 秒')
    } else if (typeof text !== 'string' || !text.trim() || [...text].length > 160) throw Error('请输入 1 至 160 个字')
    await this.command({ type:'chat', code:this.room.code, ...(sticker ? {sticker} : {text:text.trim()}) })
    if (sticker) this.nextSticker = Date.now() + 4100
  }
}
