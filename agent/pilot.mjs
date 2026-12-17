import { choices, situation, deadline } from './choices.mjs'
import { allowsNoKey } from './gui/capabilities.js'
import { decide, emptyUsage, metered } from './model.mjs'
import { stickerLabels } from './roster.mjs'
import { eventReply, seatNames } from './events.mjs'
import { observeWait, finalMessage, resultInfo } from './observation.mjs'

const autoChoices = c => choices(c,{manual:false})
const chatRate = config => config.chatRate ?? (config.chat===false ? 0 : 65)
const stickerRate = config => config.stickerRate ?? (config.sticker===false ? 0 : 15)
const draw = (rate,random) => rate>=100 || rate>0 && random()*100<rate
export const shouldTalk = (config,random=Math.random) => draw(chatRate(config),random)

export function localChoice(menu) {
  return menu.reduce((best,o) => !best || o.score > best.score ? o : best, null)
}

export async function play(c, rev, entry) {
  if (!entry || !c.room || c.room.rev !== rev || !choices(c).some(o => JSON.stringify(o.cmd) === JSON.stringify(entry.cmd))) {
    throw Error('局面已变化，请重新查看可选动作')
  }
  if (entry.cmd) await c.command({ type:'act', code:c.room.code, rev, ...entry.cmd })
}

function explainLocal(menu,entry) {
  if (!entry) return '根据最近的房间互动决定是否回应。'
  if (menu.length === 1) return '当前只有一项可执行操作。'
  const explanations = {
    openingRoll:'优先选择能带来稳定收益的天赋和移动骰。',
    use:'优先使用能直接获益或提供保护的道具，再掷骰。',
    roll:'没有更优先使用的道具，直接掷骰。',
    buy:'买入后仍保有现金储备，优先积累地产。',
    upgrade:'本次升级后仍保有现金储备。',
    buyout:'收购后仍有充足现金，且没有律师拦截。',
    bid:'含税出价未超过市价，且保留了现金储备。',
    defend:'优先用雪精灵，再考虑反弹或反制。',
    path:'优先走活动路线，没有活动时选机遇路线。',
    skip:'当前没有符合本地消费条件的选项。',
    trade:'本地策略不自动接受交易。'
  }
  return explanations[entry.cmd?.action] || (entry.cmd ? '按本地规则的优先级选择，同分取首项。' : '本次跟价超过本地策略的预算。')
}

export class Pilot {
  constructor(c, log, ask = decide, session = emptyUsage(), random = Math.random) {
    this.c = c
    this.log = log
    this.ask = ask
    this.session = session
    this.serial = 0
    this.random = random
    this.active = this.paused = false
    this.resetRoom()
    c.on('chat', m => {
      // An input arriving during inference must survive completion of that call.
      if (this.active && this.config.readChat && !m.mine && !m.bot &&
          (chatRate(this.config)>0 || stickerRate(this.config)>0)) {
        this.inbox = m
        this.job?.idle && this.job.abort()
        this.resetIdle()
      }
    })
    c.on('table', events => {
      if (!this.active || this.config.reaction === 'off' || !(chatRate(this.config)>0 || stickerRate(this.config)>0)) return
      const now = Date.now()
      for (const event of events) {
        if (!event.priority) continue
        // Keep the most significant outcome from a burst. Later snapshots
        // during an outstanding request start a new batch.
        const current = this.focus
        if (!current || now >= current.until || current === this.job?.focus || event.priority >= current.priority) {
          this.focus = {...event,ready:now+500,until:now+18000}
        }
      }
    })
    c.on('update', () => {
      const g = c.room?.game
      if (this.code !== c.room?.code) {
        this.stop('已离开原房间')
        this.resetRoom()
      }
      if (!this.active && !this.paused) return
      if (this.observedRev !== c.room?.rev || c.status !== 'online') this.resetIdle()
      if (!c.me || c.status === 'expired') {
        this.stop('席位或会话已失效')
      } else if (g?.phase === 'over') {
        if (!this.postUntil) {
          this.job?.abort()
          this.focus = this.inbox = null
          this.postUntil = Date.now()+30000
          this.log('本局结束 · 留在房间交流 30 秒')
        }
        if (c.status !== 'online') this.job?.abort()
      } else if (c.status !== 'online' || c.room.paused) {
        this.focus = null
        this.job?.abort()
      } else if (this.job && this.job.rev !== c.room.rev && (this.job.action || this.job.idle || autoChoices(c).length)) {
        this.job?.abort()
      }
    })
  }
  resetIdle() {
    this.observedRev = this.c.room?.rev
    this.quietSince = Date.now()
    this.nextScan = this.quietSince + (this.config?.idleSeconds || 0)*1000
  }
  resetRoom() {
    this.code = this.c.room?.code
    this.usage = emptyUsage()
    this.records = []
    this.inbox = null
    this.focus = null
    this.nextTalk = this.nextSticker = this.nextReply = 0
    this.nextAdvice = 0
    this.consideredRev = null
    this.done = null
    this.greeted = false
    this.postUntil = 0
    this.summarized = false
    this.reviewed = false
    this.resetIdle()
  }
  get calls() { return this.usage.calls }
  start(config,key) {
    const c = this.c
    if (!c.me || c.me.piece < 0 || c.me.out || c.me.auto || c.status !== 'online' || c.room.game?.phase === 'over') {
      throw Error('请先在准备房选好棋子，或返回自己的有效席位')
    }
    if (this.active) throw Error('AI 已经在运行')
    if (config.provider !== 'local' && !key && !allowsNoKey(config.provider,config.endpoints?.[config.provider])) throw Error('请配置所选服务的 API 密钥')
    this.config = config
    this.resetIdle()
    this.key = key
    this.active = true
    this.errors = this.cooldown = this.retryAt = 0
    this.retry = null
    this.greet = !c.room.game && chatRate(config)>0 && !this.greeted && !this.paused
    this.log((this.paused?'已恢复接管 · ':'已接管 · ') + (config.models[config.provider] || '本地策略'))
    this.paused = false
    this.timer = setInterval(() => this.tick().catch(e => {
      this.log('决策异常 · ' + e.message)
      this.retryAt = Date.now()+1500
    }), 260)
  }
  pause() {
    if (this.active) this.stop('已暂停接管，可手动操作',true)
  }
  stop(reason = '已停止接管', paused = false) {
    if (!this.active && !this.paused) return
    clearInterval(this.timer)
    this.active = false
    this.paused = paused
    this.inbox = null
    this.focus = null
    this.job?.abort()
    this.job = null
    this.key = ''
    this.log(reason)
  }
  async tick() {
    const c = this.c, r = c.room, g = r?.game, now = Date.now()
    if (this.active && this.postUntil && now >= this.postUntil) {
      this.stop('赛后交流结束')
      return
    }
    if (!this.active || c.status !== 'online' || !c.me || r.paused || c.pending || this.job || now < this.retryAt) return
    if (this.postUntil) {
      if (now < this.postUntil-29000) return
      if (!this.summarized) await this.finish()
      else if (!this.reviewed) await this.review()
      return
    }
    if (c.me.out) return
    const config = this.config, rev = r.rev
    const options = this.done === rev ? [] : autoChoices(c)
    const due = Math.min(deadline(g),options[0]?.expires ?? Infinity)
    if (!chatRate(config) && !stickerRate(config)) this.inbox = this.focus = null
    const mayTalk = chatRate(config)>0 && now >= this.nextTalk
    const maySticker = stickerRate(config)>0 && c.canSticker && now >= this.nextSticker
    const incoming = this.inbox
    const respond = incoming && now >= this.nextReply && (mayTalk || maySticker)
    const greet = this.greet && !g && mayTalk
    if (this.focus && now > this.focus.until) this.focus = null
    let focus = !respond && (mayTalk || maySticker) && now >= this.nextReply && this.focus &&
      (now >= this.focus.ready || options.length) ? this.focus : null
    let idle
    if (!options.length && !respond && !greet && g && config.idleSeconds && now >= this.nextScan) {
      this.nextScan = now+config.idleSeconds*1000
      if (mayTalk && config.adviceRate && !this.inbox && this.consideredRev !== rev) {
        if (now < this.nextAdvice) this.nextScan = Math.min(this.nextScan,this.nextAdvice)
        else {
          const waiting = observeWait(c,this.quietSince)
          if (waiting) {
            // Sample once per stable position. Polling faster must not turn
            // a 10% preference into near-certain repeated model calls.
            this.consideredRev = rev
            if (draw(config.adviceRate,this.random)) {
              idle = waiting
              focus = null
            }
          }
        }
      }
    }
    if (!options.length && !respond && !greet && !focus && !idle) return
    // Draw once per opportunity, never once per poll. An idle hint is text.
    if (greet) {
      this.greeted = true
      this.greet = false
    }
    const chat = mayTalk && shouldTalk(config,this.random)
    const sticker = !idle && maySticker && draw(stickerRate(config),this.random)
    if (!options.length && !chat && !sticker) {
      if (respond) this.inbox = null
      if (focus) this.focus = null
      return
    }
    const state = situation(c,options,config.readChat,focus,idle)
    const record = { id:++this.serial, code:r.code, at:now, rev, round:g?.round, phase:g?.phase || 'lobby',
      trigger:idle?'空闲观察':respond ? incoming.sticker?'玩家表情':incoming.emote?'棋子动作':'玩家消息' : focus?'全桌事件':greet?'进房问候':'对局操作',
      event:idle ? idle.当前进程+' · 已等待 '+idle.停留秒数+' 秒 · 剩 '+idle.剩余秒数+' 秒' : focus?.text,
      context:JSON.parse(state), status:'决策中', source:'本地策略', social:{chat,sticker} }
    this.records = [record,...this.records.slice(0,29)]
    const job = this.job = new AbortController()
    job.rev = rev
    job.focus = focus
    job.idle = idle
    job.action = !!options.length
    const current = () => this.active && this.job === job && c.room?.code === r.code && !c.room.paused && c.status === 'online'
    const valid = () => current() && !this.postUntil && !job.signal.aborted &&
      (!job.action && !idle || r === c.room) && (!idle || this.config.adviceRate>0 && deadline(g)>c.now()+300)
    try {
      const budget = idle ? Math.min(8500,deadline(g)-c.now()-500) : job.action ? Math.min(22000, due - c.now() - 1100) : 6500
      const useModel = config.provider !== 'local' && now >= this.cooldown && budget > 600 && this.retry !== rev &&
        (options.length > 1 || (chat || sticker) && (respond || greet || focus || idle || options[0]?.cmd?.action === 'roll'))
      let response
      if (useModel) {
        record.model = record.source = config.models[config.provider]
        record.effort = config.efforts?.[config.provider] || 'auto'
        const timer = AbortSignal.timeout(Math.floor(budget))
        const inputs = config.readChat ? c.chats.slice(-12) : []
        try {
          response = await metered([this.usage,this.session],record,()=>this.ask(config,this.key,state,options.length,
            {chat,sticker,labels:stickerLabels(c.me.piece),task:idle?'idle':'play'},AbortSignal.any([timer,job.signal])))
          for (const message of inputs) message.modelSeen = true
          if (!valid()) return
          this.errors = 0
        } catch (e) {
          if (!valid()) return
          this.errors++
          record.fallback = e.message
          record.source = '本地接替'
          this.log(e.message + '，改用本地策略')
          if ([400,401,402,403,404].includes(e.status)) {
            this.cooldown = Infinity
            this.log('请暂停接管，检查模型和密钥后恢复')
          } else if (idle && !e.status && timer.aborted) {
            // A slow hint must not force the next live move into fallback.
            this.nextAdvice = Date.now()+7000
            this.errors--
          } else {
            this.cooldown = Date.now() + (e.status === 429 ? 60000 : Math.min(60000,2000*2**this.errors))
          }
        }
      } else if (config.provider !== 'local') {
        record.fallback = budget <= 600 ? '即将超时' : now < this.cooldown ? '模型服务暂不可用' :
          this.retry === rev ? '上次操作未确认' : '无需模型判断'
      }
      if (!valid() || c.pending) return
      let entry = response ? options[response.choice-1] : localChoice(options)
      if (this.retry === rev) entry = options.find(o => ['roll','skip','keep'].includes(o.cmd?.action)) || entry
      record.reason = response ? response.reason || '模型未提供简述。' : explainLocal(options,entry)
      if (entry) {
        if (c.now() >= Math.min(due,entry.expires ?? Infinity)) return
        record.choice = options.indexOf(entry)+1
        if (entry.pricing) record.pricing = entry.pricing
        if (entry.cmd) {
          const {action,item,value} = entry.cmd
          record.command = {action,item,value}
        }
        record.action = entry.label
        record.status = '提交中'
        try {
          await play(c,rev,entry)
          if (this.code === r.code) this.done = rev
          record.status = entry.cmd ? '已执行' : '已等待'
          this.log((response ? '模型' : '本地')+' · '+entry.label)
        } catch (err) {
          record.status = '未确认'
          record.error = err.message
          if (valid()) {
            this.log('操作未确认 · ' + err.message)
            if (this.retry === rev) this.done = rev
            this.retry = rev
            this.retryAt = Date.now()+450
          }
          return
        }
      }
      // A committed action advances rev, but pausing or switching seats still
      // invalidates the social part of that decision.
      if (!current() || this.postUntil || c.pending) return
      let text = response?.text, icon = response?.sticker
      if (text) text = seatNames(r,text)
      if (idle) {
        if (!response) {
          const deal = idle.购地
          const tip = idle.可提醒 ? '快递快到了！可以试试磁铁卡把人吸过来转手，小心被反制。' :
            idle.商店提示 ? '背包挺满啦，买之前记得算手牌税。' :
            deal?.税额 && idle.剩余完整轮数===0 ? '收购要交'+deal.税额+'税，最后一轮先算算能不能回本。' : ''
          if (tip) text = seatNames(r,'第'+idle.行动人席位+'席，'+tip)
          record.reason = tip || '当前没有需要提醒的紧急情况。'
        }
      } else if (focus) {
        if (this.focus === focus) this.focus = null
        if (!text && !icon && (!response || config.reaction !== 'auto')) {
          const reply = eventReply(focus,config.reaction,r,c.user.id)
          if (reply) {
            if (sticker) icon = reply.sticker
            else if (chat) text = reply.text
          }
        }
        if (!response && !entry) record.reason = '关注全桌最新结算，优先回应玩家交手和收支变化。'
      } else if (greet && !text && !icon) text = '大家好，我是 AI 玩家，来一起玩一局！'
      else if (!response && respond && (incoming.sticker || incoming.emote)) {
        if (sticker) icon = incoming.sticker === 'hello' ? 'hello' : incoming.sticker === 'praise' ? 'thanks' : 'wow'
        else if (chat && incoming.sticker === 'hello') text = '你好呀！'
      } else if (!response && respond && /你好|hello|嗨|哈喽/i.test(incoming.text)) {
        if (chat) text = '你好呀，祝你掷个好点数！'
        else icon = 'hello'
      } else if (!response && entry && sticker && ['buy','buyout','upgrade','defense'].includes(g?.phase) && entry.cmd?.action !== 'skip') {
        icon = g.phase === 'defense' ? 'wow' : 'praise'
      }
      if (respond && this.inbox === incoming) this.inbox = null
      if (respond || focus) this.nextReply = Date.now()+3500
      // A live slider change may revoke permission during model latency.
      const speak = chat && text && chatRate(this.config)>0
      if (speak || sticker && stickerRate(this.config)>0 && icon && c.canSticker) {
        this.nextTalk = Date.now()+10000
        this.nextSticker = Date.now()+6500
        try {
          await c.chat(speak ? {text} : {sticker:icon})
          if (idle && valid()) {
            this.nextAdvice = Date.now()+7000
            this.focus = null
          }
          record.sent = speak ? text : '表情 · '+stickerLabels(c.me?.piece)[icon]
          if (!entry) record.status = '已发送'
        } catch (e) {
          record.error = '互动未发送 · '+e.message
          if (!entry) record.status = '未发送'
          this.log(record.error)
        }
      } else if (!entry) record.status = '未回复'
    } finally {
      if (record.status === '决策中') record.status = '已取消'
      record.elapsed = Date.now()-now
      c.journal?.decision(record)
      if (this.job === job) this.job = null
    }
  }
  async review() {
    this.reviewed = true
    const {c,config} = this
    const budget = Math.min(16000,this.postUntil-Date.now()-500)
    if (!c.journal || config.provider==='local' || Date.now()<this.cooldown || budget<1000) return
    const input = c.journal.reviewInput()
    if (!input) return
    const r=c.room, model=config.models[config.provider]
    const record = {id:++this.serial,code:r.code,at:Date.now(),rev:r.rev,round:r.game.round,phase:'over',
      trigger:'模型复盘',source:model,model,effort:config.efforts[config.provider],context:{...input,选项:[]},status:'决策中'}
    this.records = [record,...this.records.slice(0,29)]
    const job = this.job = new AbortController()
    try {
      const response = await metered([this.usage,this.session],record,()=>this.ask(config,this.key,JSON.stringify(input),0,
        {chat:false,sticker:false,task:'review'},AbortSignal.any([job.signal,AbortSignal.timeout(budget)])))
      if (job.signal.aborted || !this.active || c.room?.code!==r.code || Date.now()>=this.postUntil) {
        record.status='已取消'
        return
      }
      if (!c.journal.saveAnalysis(r.code,response.review)) throw Error('复盘未写入')
      record.status='已保存'
      record.reason=response.review.lesson
    } catch(e) {
      record.status='保留本地复盘'
      record.fallback=e.message
      this.log('模型复盘未完成 · '+e.message)
    } finally {
      record.elapsed=Date.now()-record.at
      c.journal.decision(record)
      if (this.job===job) this.job=null
    }
  }
  async finish() {
    const c = this.c, r = c.room, config = this.config
    this.summarized = true
    if (!shouldTalk(config,this.random)) return
    const state = situation(c,[],config.readChat)
    const record = {id:++this.serial,code:r.code,at:Date.now(),rev:r.rev,round:r.game.round,phase:'over',
      trigger:'赛后感言',source:'本地策略',context:JSON.parse(state),status:'决策中'}
    this.records = [record,...this.records.slice(0,29)]
    const job = this.job = new AbortController()
    let text = finalMessage(resultInfo(c))
    record.reason = '按获胜席位和本局地产数量送上赛后感言。'
    try {
      if (config.provider !== 'local' && Date.now()>=this.cooldown) {
        record.model = config.models[config.provider]
        record.effort = config.efforts[config.provider]
        try {
          const response = await metered([this.usage,this.session],record,()=>this.ask(config,this.key,state,0,
            {chat:true,sticker:false,task:'finish'},AbortSignal.any([job.signal,AbortSignal.timeout(11000)])))
          if (response.text) {
            record.source = record.model
            record.reason = response.reason
            text = response.text
          }
        } catch(e) { record.fallback = e.message }
      }
      if (job.signal.aborted || !this.active || c.room?.code !== r.code || Date.now()>=this.postUntil || !chatRate(this.config)) return
      text = seatNames(r,text)
      await c.chat({text})
      record.sent = text
      record.status = '已发送'
      this.log('赛后感言 · '+text)
    } catch(e) {
      record.status = '未发送'
      record.error = e.message
    } finally {
      if (record.status === '决策中') record.status = '已取消'
      record.elapsed = Date.now()-record.at
      c.journal?.decision(record)
      if (this.job === job) this.job = null
    }
  }
}
