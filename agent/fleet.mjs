import { Controller } from './controller.mjs'

// Requests carry a tab id. There is no global "current player" shared
// by different accounts or background timers.
export class Fleet {
  constructor(settings) {
    this.settings = settings
    this.slots = new Map()
    this.reminders = new Map()
    this.excluded = new Set()
    this.interactions = new Map()
    for (const [id,profile] of settings.tabs) this.slots.set(id,new Controller(profile,this))
  }
  occupied(id, except) {
    return [...this.slots.values()].some(s=>s!==except && (s.reserved===id || s.selected===id && s.c?.status!=='expired'))
  }
  managed(base,tabId,id) {
    return [...this.slots.values()].some(s=>s.settings.id!==tabId && s.c?.base===base && s.c?.user?.id===id)
  }
  // Share only short-lived event keys among automated seats on this table.
  // A direct question goes to the named seat. Manual chat bypasses this.
  claim(c,kind,key,message) {
    const room=c.room
    if (!room) return false
    const peers=[...this.slots.values()].filter(s=>s.c?.base===c.base && s.c?.room?.code===room.code &&
      s.c.status==='online' && s.pilot?.active && !s.c.me?.out)
    if (peers.length<2) return true
    if (message?.text && !message.sticker && !message.emote) {
      const named=peers.filter(s=>s.c.me?.name && s.settings.config.readChat && s.settings.config.chatRate &&
        message.text.includes(s.c.me.name)).sort((a,b)=>b.c.me.name.length-a.c.me.name.length)
      if (named.length && named[0].c!==c) return false
    }
    const now=Date.now()
    for (const [id,end] of this.interactions) if (end<=now) this.interactions.delete(id)
    const prefix=c.base+room.code+'/'
    const id=prefix+kind+'/'+key
    const gap=prefix+(kind==='advice'?'hint':kind==='reply'?'replyGap':'reaction')
    if (this.interactions.has(id) || this.interactions.has(gap)) return false
    this.interactions.set(id,now+60000)
    this.interactions.set(gap,now+(kind==='advice'?7000:kind==='reply'?1800:4500))
    return true
  }
  roomTaken(c,code) {
    return [...this.slots.values()].some(s=>s.c && s.c!==c && s.c.base===c.base &&
      (s.resident.joining===code || s.c.room?.code===code && s.c.me))
  }
  tabs() {
    return [...this.slots].map(([id,s])=>({
      id,label:s.c?.user?.displayName || s.settings.label,selected:s.selected, connection:s.c?.status||'offline',
      active:!!s.pilot?.active, paused:!!s.pilot?.paused, code:s.c?.room?.code,
      resident:!!s.resident.enabled, phase:s.c?.room?.game?.phase, provider:s.settings.config.provider,
      attention:s.attention(), lastChat:s.c?.chats?.findLast(m=>!m.mine)?.seq,
      fallback:!!s.pilot?.active && s.pilot.cooldown>Date.now()
    }))
  }
  async invoke(op,args={}) {
    const id = args.tab ?? 'main'
    const slot = this.slots.get(id)
    if (op === 'tabs') return this.tabs()
    if (!slot) throw Error('该账号标签已关闭，请切换到其他标签')
    if (op === 'new_tab') {
      const tab = this.settings.addTab()
      this.slots.set(tab.id,new Controller(tab,this))
      return {id:tab.id}
    }
    if (op === 'close_tab') {
      if (id === 'main' || slot.busy || slot.c?.room || slot.resident.enabled) throw Error('请先关闭常驻、离房，再删除副标签')
      slot.disconnect()
      this.settings.removeTab(id)
      this.slots.delete(id)
      return {id:'main'}
    }
    if (op === 'copy_key') {
      const other = this.slots.get(args.from)
      if (!other || other===slot || slot.busy || slot.pilot?.active || slot.resident.enabled) throw Error('当前不能复制密钥')
      const p=args.provider
      const target=slot.settings.config
      if (args.endpoint!==undefined && args.endpoint!==target.endpoints[p] ||
          args.protocol!==undefined && args.protocol!==target.protocols[p]) throw Error('请先保存相同的接口地址和协议')
      const key=other.settings.modelKey(p,target.endpoints[p],target.protocols[p])
      if (!key) throw Error('来源标签没有保存该密钥')
      const s = slot.settings
      s.configure({...s.config,provider:args.provider,model:s.config.models[args.provider],key})
      return {saved:s.saved}
    }
    const data = await slot.invoke(op,args)
    if (op === 'view') Object.assign(data,{tabs:this.tabs(),tab:id,preferred:slot.settings.preferred})
    return data
  }
  disconnect() {
    for (const slot of this.slots.values()) slot.disconnect()
    this.interactions.clear()
  }
}
