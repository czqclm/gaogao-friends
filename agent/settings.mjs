import { join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { pieces } from './roster.mjs'
import { defaults } from './model.mjs'
import { capabilities, effortFor, normalizeEndpoint, normalizeProtocol, validModel, providers, defaultProtocols, defaultEndpoints } from './gui/capabilities.js'
import { gameURL, ONLINE } from './game.mjs'

export const maxAccounts = 3
const random = () => randomBytes(16).toString('hex')
const digest = value => createHash('sha256').update(value).digest('hex')
export function privateDir(dir) {
  mkdirSync(dir,{recursive:true,mode:0o700})
}
export function writePrivate(path, data) {
  const tmp = path+'.'+random()
  try {
    writeFileSync(tmp,data,{flag:'wx',mode:0o600})
    renameSync(tmp,path)
  } catch (e) {
    try { unlinkSync(tmp) } catch {}
    throw e
  }
}

// The renderer never receives the API key or a session cookie. Without an
// OS key store (including Linux basic_text) use memory for these values.
export class Secrets {
  constructor(dir,storage) {
    this.file=join(dir,'secrets.json')
    this.storage=storage
    if (!storage || !storage.isEncryptionAvailable() || (typeof storage.getSelectedStorageBackend==='function' && storage.getSelectedStorageBackend()==='basic_text')) {
      this.temp=new Map()
    } else {
      this.encrypted=existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):{}
    }
  }
  access(id,op,input) {
    if (this.temp) {
      if (op==='get') return this.temp.get(id)
      if (op==='set') this.temp.set(id,input)
      else this.temp.delete(id)
      return
    }
    try {
      if (op==='get') {
        const encoded=this.encrypted[id]
        if (!encoded) return
        const saved=JSON.parse(this.storage.decryptString(Buffer.from(encoded,'base64')))
        if (saved.id!==id) throw Error()
        return saved.value
      }
      const next={...this.encrypted}
      if (op==='set') next[id]=this.storage.encryptString(JSON.stringify({id,value:input})).toString('base64')
      else delete next[id]
      writePrivate(this.file,JSON.stringify(next))
      this.encrypted=next
    } catch {
      throw Error('系统凭据存储不可用，请检查系统密钥环或重新登录')
    }
  }
}

const ranges={chatRate:[0,100],stickerRate:[0,100],adviceRate:[0,100],idleSeconds:[0,300],scanSeconds:[3,3600],preferredPiece:[-1,pieces.length-1]}
function sliders(config,values) {
  for (const [name,[min,max]] of Object.entries(ranges)) {
    if (values[name]===undefined) continue
    if (!Number.isInteger(values[name]) || values[name]<min || values[name]>max) throw Error('请检查范围 '+min+'～'+max)
    config[name]=values[name]
  }
  config.chat=config.chatRate>0
  config.sticker=config.stickerRate>0
}
function configFor(raw={}) {
  const cfg=structuredClone(defaults)
  if ([3,6,12,22].includes(raw.decisionSeconds)) cfg.decisionSeconds=raw.decisionSeconds
  for (const k of ['provider','prompt','readChat','reaction']) if (raw[k]!==undefined) cfg[k]=raw[k]
  for (const [field,initial] of Object.entries({models:{},efforts:{},endpoints:defaultEndpoints,protocols:defaultProtocols})) {
    cfg[field]={...initial,...cfg[field]}
    for (const p of providers) if (typeof raw[field]?.[p]==='string') cfg[field][p]=raw[field][p]
  }
  sliders(cfg,raw)
  return cfg
}

function secretId(slot,p,cfg) {
  const endpoint=normalizeEndpoint(p,cfg.endpoints[p]), protocol=normalizeProtocol(p,cfg.protocols[p])
  return slot.id+'-api-'+p+'-'+digest(JSON.stringify([endpoint,protocol]))
}
const gameSecret=a=>'game-'+digest(JSON.stringify([a.id,a.base,a.uid]))

export class Settings {
  constructor(dir,storage,parent=null,id='main',profile={}) {
    this.id=id
    this.root=parent||this
    this.dir=dir
    if (!parent) {
      privateDir(dir)
      this.secrets=new Secrets(dir,storage)
      // Do not overwrite a secure profile if the keyring is unavailable.
      this.file=join(dir,this.secrets.temp?'session-preferences.json':'preferences.json')
      profile=existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):{}
    } else this.secrets=parent.secrets
    this.label=profile.label||'玩家 1'
    this.config=configFor(profile.config)
    this.saved=this.secrets.temp?[]:(profile.saved||[]).filter(x=>providers.includes(x))
    this.preferred=profile.preferred
    if (parent) return
    this.library=this.secrets.temp?[]:(profile.accounts||[]).slice(0,maxAccounts)
    this.tabs=new Map([['main',this]])
    for (const t of profile.tabs||[]) {
      if (this.tabs.size>=maxAccounts) break
      if (/^[a-f0-9]{16}$/.test(t.id)) this.tabs.set(t.id,new Settings(dir,null,this,t.id,t))
    }
  }
  get accounts() { return this.root.library }
  addTab() {
    if (this.tabs.size>=maxAccounts) throw Error('最多同时使用 3 个玩家标签')
    const id=random().slice(0,16)
    let n=2
    while ([...this.tabs.values()].some(t=>t.label==='玩家 '+n)) n++
    const tab=new Settings(this.dir,null,this,id,{label:'玩家 '+n})
    this.tabs.set(id,tab)
    this.persist()
    return tab
  }
  removeTab(id) {
    const tab=this.tabs.get(id)
    if (!tab || id==='main') throw Error('主标签不能删除')
    for (const p of tab.saved) this.secrets.access(secretId(tab,p,tab.config),'delete')
    this.tabs.delete(id)
    this.persist()
  }
  persist() {
    if (this!==this.root) return this.root.persist()
    const record=({id,label,config,saved,preferred})=>this.secrets.temp?{id,label,config}:{id,label,config,saved,preferred}
    const state={...record(this),tabs:[...this.tabs.values()].slice(1).map(record)}
    if (!this.secrets.temp) state.accounts=this.accounts
    writePrivate(this.file,JSON.stringify(state,null,2))
  }
  remember(server,user,cookie) {
    const base=gameURL(server)
    if (!Number.isSafeInteger(user.uid) || !cookie) throw Error('游戏登录信息无效')
    const old=this.accounts.find(a=>a.base===base&&a.uid===user.uid)
    if (!old&&this.accounts.length>=maxAccounts) throw Error('最多添加 3 个账号，请先移除不再使用的账号')
    const account={id:old?.id||random().slice(0,16),server:base===ONLINE?'online':base,base,
      uid:user.uid,avatar:user.avatar,display:user.displayName||user.name}
    this.secrets.access(gameSecret(account),'set',cookie)
    this.root.library=[account,...this.accounts.filter(a=>a!==old)]
    this.persist()
    return account
  }
  account(id) {
    const a=this.accounts.find(a=>a.id===id)
    if (!a || gameURL(a.base)!==a.base) throw Error('找不到账号，请重新登录')
    return a
  }
  cookie(id) {
    const cookie=this.secrets.access(gameSecret(this.account(id)),'get')
    if (!cookie) throw Error('登录记录不可用，请重新登录')
    return cookie
  }
  forget(id) {
    const a=this.account(id)
    this.secrets.access(gameSecret(a),'delete')
    this.root.library=this.accounts.filter(x=>x.id!==id)
    for (const slot of this.root.tabs.values()) if(slot.preferred===id) slot.preferred=undefined
    this.persist()
  }
  modelKey(p,endpoint,protocol) {
    if (!this.saved.includes(p)||!providers.includes(p)) return ''
    if (endpoint!==undefined && normalizeEndpoint(p,endpoint)!==this.config.endpoints[p] ||
        protocol!==undefined && normalizeProtocol(p,protocol)!==this.config.protocols[p]) {
      throw Error('接口地址或协议已改变，请重新输入对应密钥')
    }
    return this.secrets.access(secretId(this,p,this.config),'get')||''
  }
  tune(values) {
    const cfg=structuredClone(this.config)
    sliders(cfg,values)
    this.config=cfg
    this.persist()
  }
  configure(values) {
    const {provider:p,model,prompt,readChat,reaction,effort,key,clear}=values
    if (p!=='local'&&!providers.includes(p)) throw Error('请选择服务商')
    if (typeof prompt!=='string'||prompt.length>3000) throw Error('玩法提示词最多 3000 字')
    const plain=[model,values.endpoint,prompt].filter(s=>typeof s==='string')
    const looksSecret=/(?:sk-(?:proj-|ant-)?[a-z0-9_-]{16,}|AIza[\w-]{30,}|github_pat_[\w]{16,}|gh[pousr]_[a-z0-9]{16,}|AKIA[A-Z0-9]{16})/i
    const matches=k=>k?.length>=6 && plain.some(s=>s.includes(k))
    if (plain.some(s=>looksSecret.test(s)) || matches(key) || this.saved.some(provider=>matches(this.modelKey(provider)))) {
      throw Error('密钥只能粘贴到 API 密钥栏，请检查提示词、模型和接口地址')
    }
    const cfg=structuredClone(this.config)
    if (readChat!=null && typeof readChat!=='boolean') throw Error('聊天设置无效')
    Object.assign(cfg,{provider:p,prompt,readChat:readChat??cfg.readChat})
    if (values.decisionSeconds!==undefined) {
      if (![3,6,12,22].includes(values.decisionSeconds)) throw Error('请选择可用的决策等待时间')
      cfg.decisionSeconds=values.decisionSeconds
    }
    sliders(cfg,values)
    if (reaction!==undefined) {
      if (!['auto','cheer','tease','off'].includes(reaction)) throw Error('请检查全桌反馈风格')
      cfg.reaction=reaction
    }
    if (p!=='local') {
      if (!validModel(model)) throw Error('请输入有效的模型名称')
      const protocol=normalizeProtocol(p,values.protocol??cfg.protocols[p])
      const endpoint=normalizeEndpoint(p,values.endpoint??cfg.endpoints[p])
      if (capabilities(p,model,protocol).kind==='other') throw Error('请选择支持文本决策的模型')
      const oldId=this.saved.includes(p)?secretId(this,p,this.config):null
      cfg.endpoints[p]=endpoint
      cfg.protocols[p]=protocol
      cfg.efforts[p]=effortFor(p,model,effort??(cfg.models[p]===model?cfg.efforts[p]:'auto'),protocol)
      cfg.models[p]=model
      const id=secretId(this,p,cfg)
      if (oldId && id!==oldId && !clear && !key) throw Error('接口地址或协议已改变，请先清除原密钥或重新输入新密钥')
      if (clear || key) {
        if (!clear) {
          if (typeof key!=='string'||!/^[!-~]{1,4096}$/.test(key)) throw Error('密钥不可包含空白或控制字符')
          this.secrets.access(id,'set',key)
        }
        if (oldId && (clear||id!==oldId)) this.secrets.access(oldId,'delete')
        this.saved=this.saved.filter(x=>x!==p)
        if (!clear) this.saved.push(p)
      }
    }
    this.config=cfg
    this.persist()
  }
}
