import { Controller } from './controller.mjs'

// Requests carry a tab id. There is no global "current player" shared
// by different accounts or background timers.
export class Fleet {
  constructor(settings) {
    this.settings = settings
    this.slots = new Map()
    this.reminders = new Map()
    this.excluded = new Set()
    for (const [id,profile] of settings.tabs) this.slots.set(id,new Controller(profile,this))
  }
  occupied(id, except) {
    return [...this.slots.values()].some(s=>s!==except && (s.reserved===id || s.selected===id && s.c?.status!=='expired'))
  }
  managed(base,tabId,id) {
    return [...this.slots.values()].some(s=>s.settings.id!==tabId && s.c?.base===base && s.c?.user?.id===id)
  }
  tabs() {
    return [...this.slots].map(([id,s])=>({
      id,label:s.c?.user?.displayName || s.settings.label,selected:s.selected, connection:s.c?.status||'offline',
      active:!!s.pilot?.active, paused:!!s.pilot?.paused, code:s.c?.room?.code,
      resident:!!s.resident.enabled, phase:s.c?.room?.game?.phase, provider:s.settings.config.provider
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
  }
}
