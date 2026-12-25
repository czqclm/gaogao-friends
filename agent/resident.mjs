import { decide, metered } from './model.mjs'
import { allowsNoKey } from './gui/capabilities.js'
import { shouldTalk } from './pilot.mjs'
import { modeTitle } from './gui/rules.js'

// A room owner can decline automated seats, but cannot issue arbitrary
// commands. Use only the authenticated sender on the actual chat packet.
export function hostRequest(c,m) {
  if (!m.host || m.mine || m.bot || m.sticker || m.emote || !c.me || !m.text) return
  const plain = s=>s.normalize('NFKC').toLowerCase().replace(/[\s，,。.!！、~～]+/g,'')
  const text = plain(m.text)
  const invitation = /别走|别退|不要退|不用退|别离开|不用走|不要走|不要离开|不是不|没说|谁说|为什么|(?:不想让|不要|不用|别让|不需要).{0,10}(?:离开|退出|走了)/
  if (invitation.test(text) || /[?？]/.test(text) && !/(?:请|麻烦|能不能|可以).*(?:退出|退房|离开)/.test(text)) return
  const named = c.room.players.filter(p=>p.name && text.includes(plain(p.name)))
    .filter(p=>!c.room.players.some(q=>q!==p && q.name && plain(q.name).includes(plain(p.name)) && text.includes(plain(q.name))))
  const mine = named.some(p=>p.id===c.me.id)
  const group = /(?:所有|全部|全体)(?:ai|人机|机器人)|(?:ai|人机|机器人)(?:都|全)/.test(text)
  if (!group && named.length && !mine) return
  const line = mine ? text.replaceAll(plain(c.me.name),'你') : text
  const refusal = /(?:不要|不想要?|不欢迎|不需要|不用|拒绝|禁止|别|不允许|不带|不跟|不和|不接受|不准)(?:再|有|让|加|带|来|和|跟|请|任何|这个|那个|玩|开)*(?:ai|人机|机器人|电脑玩家|人工智能|你进|你来|你加入)/
  const leave = /(?:ai|人机|机器人|电脑玩家|你).{0,6}(?:退出|出去|退房|离开|别进|不要进|别来|别加入|先退|退一下|走吧|走开|滚)|^(?:请|麻烦)?(?:你)?(?:退出房间|退房|出去吧|离开房间)/
  const humanOnly = /只(?:要|想和|限|玩)真人|纯真人|no(?:ai|bots)|(?:ai|bot)(?:please)?leave/
  if (!refusal.test(line) && !leave.test(line) && !humanOnly.test(line)) return
  return group || !mine && /ai|人机|真人|机器人|电脑玩家|人工智能|bots/.test(line) ? 'all':'one'
}

export function candidates(rooms) {
  return rooms.filter(r=>!r.private && !r.member && r.phase==='lobby' && r.humans>0 &&
    r.count>0 && r.count<8 && /^[A-Z0-9]{6}$/.test(r.code))
    .sort((a,b)=>b.humans-a.humans || a.bots-b.bots || a.code.localeCompare(b.code))
}

// One opt-in supervisor per slot, never automatically enabled on restart.
export class Resident {
  constructor(slot,ask=decide,random=Math.random) {
    this.slot = slot
    this.ask = ask
    this.random = random
    this.enabled = false
    this.message = ''
    this.next = 0
    this.avoid = new Map()
    this.excluded = slot.fleet?.excluded || new Set()
  }
  blocked(code) {
    const prefix = this.slot.c.base+code
    return this.excluded.has(prefix) || this.excluded.has(prefix+'#'+this.slot.selected)
  }
  occupied(code) {
    return !!this.slot.fleet?.roomTaken(this.slot.c,code)
  }
  bind(c) {
    c.on('chat',m=>{
      const slot = this.slot
      if (slot.c!==c || c.room?.game?.phase==='over' || (!this.enabled && !slot.pilot?.active)) return
      const request = hostRequest(c,m)
      if (!request) return
      const code = c.room.code
      this.excluded.add(c.base+code+(request==='all'?'':'#'+slot.selected))
      slot.pilot?.stop('房主要求 AI 退出')
      this.rejected = code
      const leave = async()=>{
        if (slot.c!==c || c.room?.code!==code) { this.rejected = null; return }
        if (!slot.busy && !c.pending && c.status==='online') {
          try {
            await slot.invoke('leave',{code,automatic:true})
            slot.log('已按房主要求离开 '+code+'，不再自动加入')
            this.rejected = null
            return
          } catch { /* retry only while still connected to this same seat */ }
        }
        if (c.status!=='expired') this.leaveTimer = setTimeout(leave,400)
      }
      clearTimeout(this.leaveTimer)
      this.leaveTimer = setTimeout(leave,0)
    })
  }
  unbind() {
    clearTimeout(this.leaveTimer)
    this.rejected = null
    this.lastTable = null
    this.joining = null
    this.avoid.clear()
  }
  set(enabled,continuingPilot=null) {
    if (typeof enabled !== 'boolean') throw Error('请选择是否常驻')
    if (this.enabled === enabled) return
    const {c,settings:s} = this.slot
    if (enabled) {
      const inPlace=continuingPilot && continuingPilot===this.slot.pilot && continuingPilot.active &&
        c?.room?.game && continuingPilot.code===c.room.code
      if (c?.status !== 'online' || c.room && !inPlace) throw Error('请先登录，在大厅开启常驻')
      this.key = s.modelKey(s.config.provider)
      if (s.config.provider!=='local' && !this.key && !allowsNoKey(s.config.provider,s.config.endpoints?.[s.config.provider])) throw Error('请先保存模型密钥')
      this.abort = new AbortController()
      this.enabled = true
      this.next = 0
      this.lastTable = inPlace ? c.room.code : null
      this.timer = setInterval(()=>this.step().catch(e=>this.slot.log(e.message)),500)
      this.message = '等待扫描公开准备房'
    } else {
      this.enabled = false
      clearInterval(this.timer)
      this.abort?.abort()
      this.key = ''
      this.message = ''
      this.next = 0
    }
    this.slot.log(enabled?'已开启常驻':'已关闭常驻')
  }
  status() {
    return {enabled:this.enabled,message:this.message,nextMs:Math.max(0,this.next-Date.now()),busy:!!this.scanning}
  }
  async select(rooms,signal) {
    const {settings:{config},session} = this.slot
    if (config.provider==='local') return rooms[0]
    const menu = rooms.map(({count,humans,bots,mode},i)=>({choice:i+1,席位:count,真人:humans,人机:bots,模式:modeTitle({mode})}))
    menu.push({choice:menu.length+1,label:'继续等待'})
    const state = JSON.stringify({任务:'选择是否加入公开准备房',选项:menu})
    const result = await metered([session],{},()=>this.ask(config,this.key,state,menu.length,
      {chat:false,sticker:false,task:'hall'},AbortSignal.any([signal,AbortSignal.timeout(8000)])))
    if (!signal.aborted && result.reason) this.slot.log('大厅选择 · '+result.reason)
    return rooms[result.choice-1]
  }
  async step() {
    const slot = this.slot, {c,pilot,settings:s} = slot
    if (!this.enabled || slot.busy || this.rejected || this.scanning || !c || c.pending) return
    if (c.status === 'expired') { this.set(false); return }
    if (c.status !== 'online') return
    const signal = this.abort.signal
    const now = Date.now(), r = c.room
    const interval = s.config.scanSeconds*1000
    if (r) {
      this.next = 0
      if (r.game?.phase==='over') {
        this.message = '赛后交流，结束后自动离房'
        if (!pilot.postUntil || now < pilot.postUntil || now < (this.retryLeave || 0)) return
        this.retryLeave = now+5000
        await slot.invoke('leave',{code:r.code,automatic:true})
        return
      }
      this.message = r.game ? '正在对局' : '等待房主开局'
      if (!r.game && !r.paused && !this.reminded && now-this.joinedAt>=20000 && r.hostId!==c.user.id &&
          pilot.active && !pilot.quiet && !pilot.job && r.players.length>=3 &&
          r.players.every(p=>(p.bot||p.online) && p.piece>=0)) {
        this.reminded = true
        const shared = slot.fleet?.reminders
        const code = c.base+r.code
        if (shared?.get(code)>now || !shouldTalk(s.config,this.random)) return
        shared?.set(code,now+90000)
        await c.chat({text:'房主，大家都选好棋子啦，准备好了就开局吧！'})
        slot.log('已提醒房主开局')
      }
      return
    }
    if (this.lastTable) {
      this.avoid.set(this.lastTable,now+60000)
      this.lastTable = null
      this.next = now+interval
      this.message = '已回大厅，等待下一次扫描'
    }
    if (now < this.next) return
    for (const [code,until] of this.avoid) if (until<=now) this.avoid.delete(code)
    this.scanning = true
    this.message = '正在扫描公开准备房'
    const current = ()=>!signal.aborted && slot.c===c && c.status==='online' && !c.room
    try {
      const rooms = candidates(await slot.invoke('hall')).filter(o=>!this.avoid.has(o.code) && !this.blocked(o.code) && !this.occupied(o.code))
      if (!current()) return
      if (!rooms.length) { this.message = '暂无可加入的公开准备房'; return }
      this.message = '发现 '+rooms.length+' 个准备房，正在选择'
      const picked = await this.select(rooms,signal)
      if (!current()) return
      if (!picked) { this.message = '决定继续等待'; return }
      const available = candidates(await slot.invoke('hall')).find(o=>o.code===picked.code)
      if (!current() || !available || this.blocked(picked.code) || this.occupied(picked.code)) return
      this.avoid.set(picked.code,now+30000)
      this.joining=picked.code
      try { await slot.invoke('join',{code:picked.code,automatic:true}) }
      finally { this.joining=null }
      if (slot.c!==c || c.room?.code !== picked.code) return
      if (this.rejected) return
      if (!c.me || c.me.piece<0 || c.room.private || this.blocked(picked.code) || signal.aborted) {
        if (!c.me || !c.room.game || this.blocked(picked.code)) await slot.invoke('leave',{code:picked.code,automatic:true})
        return
      }
      pilot.start(s.config,this.key)
      this.lastTable = picked.code
      this.joinedAt = Date.now()
      this.reminded = false
      slot.log('常驻已入座 · '+picked.code)
    } catch (e) {
      if (!signal.aborted) {
        this.message = '扫描未完成 · '+e.message
        slot.log(this.message)
        if ([400,401,402,403,404].includes(e.status)) this.set(false)
      }
    } finally {
      this.scanning = false
      if (!signal.aborted && !c.room) this.next = Date.now()+interval
      slot.changed?.()
    }
  }
}
