import { lastSnapshot, ReviewTimeline } from './timeline.mjs'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { privateDir, writePrivate } from './settings.mjs'
import { bond, globalShenzhen, rulesFor, talents, diceTypes } from './headless.mjs'
import { seatRedactor } from './events.mjs'
import { reverseMove } from './observation.mjs'
import { closingFacts, closingLine, finalePayments } from './finale.mjs'
import { modeTitle } from './gui/rules.js'
import { iteration } from './roster.mjs'

export const MEMORY_BYTES = 4096
const compact = (s,length) => [...String(s)].slice(0,length).join('')
const read = (file,fallback) => existsSync(file) ? readFileSync(file,'utf8') : fallback
const percent = (wins,total) => total ? Math.round(wins*100/total)+'%' : '—'

export function handbook(board,c) {
  const rows = rulesFor(c).bookEntries(board)
  return new Map(rows.map(e=>[e.kind+':'+e.id,e]))
}

function retrieve(c, book, observation) {
  const {updates,release:latest,tips,rules} = rulesFor(c)
  const server=iteration(c.release) ?? 0
  const allCities=globalShenzhen(c)
  const g = c.room.game, p = c.room.players[observation?.行动人席位-1] || c.me
  const keys = []
  if (observation?.磁铁可选目标席位) keys.push('item:magnet','item:parcel')
  if (g?.defense) keys.push('item:'+g.defense.item)
  if (g?.card) keys.push((g.card.kind==='challenge'?'challenge':'chance')+':'+g.card.id)
  if (reverseMove(c.room) || g?.phase==='roll' && p.items?.includes('reverse')) keys.push('item:reverse')
  if (g?.phase==='opening') for (const id of p.talents || []) keys.push('talent:'+id)
  if (g?.phase==='roll') for (const id of p.items || []) keys.push('item:'+id)
  if (g?.parcels?.length) keys.push('item:parcel')
  if (g?.news) keys.push('event:'+g.news)
  keys.push('land:'+p.pos, 'talent:'+p.talent,'spirit:'+p.spirit,'die:'+p.die)
  const rows = [...new Set(keys)].map(k=>book.get(k)).filter(Boolean).slice(0,2)
  const hints = rows.map(e=>{
    if (e.quizRewards && !g?.card?.quiz && g?.card?.id===e.id) {
      return compact([g.card.title,g.card.description].filter(Boolean).join(' · '),115)
    }
    const legacyRent = server<90 && !g?.rentBoostPct
    if (e.kind==='item' && (legacyRent && ['doubleRent','street'].includes(e.id) ||
        e.id==='gift' && server<89 || server<86 && ['deed','forceAuction'].includes(e.id))) {
      const desc=c.board.items.find(it=>it.id===e.id)?.desc
      return compact(e.title+(desc?' · '+desc:''),115)
    }
    const route = e.key==='item:reverse' && g?.phase==='path' && g.reverse
    const detail = route ? e.details.find(d=>d.label==='反向选路')?.text : undefined
    let details = legacyRent ? e.details.filter(d=>!d.text.includes('阶梯涨租') && d.label!=='阶梯涨租' && d.label!=='租金上限') : e.details
    // The inventory section explains use, not the initial draw. Don't
    // suggest a new draft once play has started or on legacy saves.
    if (!c.me?.itemOffers?.length) details=details.filter(d=>d.label!=='开局道具')
    if (finalePayments(c.release)!=='immediate') {
      details=details.filter(d=>d.label!=='破产淘汰' && !(e.id==='gift' && d.label==='风险'))
    }
    if (!allCities) details=details.filter(d=>!d.text.includes('深圳羁绊') &&
      !(e.kind==='land' && e.city===0 && ['城市羁绊','折扣范围'].includes(d.label)))
    return compact(e.title+' · '+(detail || e.summary+' '+details.map(d=>d.text).join(' ')),115)
  })
  if (g?.businessRules && g.phase!=='over' && (g.phase==='liquidate' || g.finale?.start)) {
    const title=g.phase==='liquidate'?'紧急变卖':g.phase==='settle'?'轮末交费':null
    const info=title?rules.find(row=>row.title===title)?.summary:closingFacts(c.room,p,c.release)?.规则
    if (info) hints.unshift(compact(info,135))
  }
  const subject = {buyout:'收购',upgrade:'升级',auction:'拍卖',shop:'商店',path:'岔路',ballot:'宝箱',over:'净资产'}[g?.phase]
  if (subject && !(g.phase==='path' && g.reverse)) {
    const tip = tips.find(t=>(allCities || !t.title.includes('深圳羁绊')) && (t.title.includes(subject)||t.summary.includes(subject)))
    if (tip) hints.push(compact(tip.summary,75))
  }
  if (p && !p.out && bond(p,0) && (['buy','upgrade','buyout','prize','auction'].includes(g?.phase) ||
      g?.phase==='roll' && (p.items?.includes('permit') || g.trades?.length))) {
    hints.push('深圳羁绊生效，'+(allCities?'全图':'仅深圳')+'空地八折，升级六折（含许可证）。收购、竞拍和交易不享受此折扣。')
  }
  if (g?.trades?.length || g?.phase==='roll' && g.turn===c.room.players.indexOf(c.me)) {
    const trade=rules.find(r=>r.title===(g.trades?.length?'议价计时':'交易次数'))
    if (trade) hints.push(compact(trade.summary,135))
  }
  const terms = [...rows.map(e=>e.title),subject].filter(Boolean)
  const available=server>=latest.iteration ? updates : updates.filter(e=>Number(e.id.slice(1))<=server)
  const update = available.find(e=>terms.some(k=>e.title.includes(k)))
  return {资料版本:latest.edition, 最新公告:available[0]?.title,
    相关更新:update ? compact(update.id+' '+update.title+' '+update.changes[0],95) : undefined,
    相关规则:hints}
}

// Store the detailed timeline locally. Only generated, bounded lessons go back
// to the model. Room text, chat, player names, keys and cookies never become rules.
export class Journal {
  constructor(dir,c,log) {
    this.c = c
    this.log = log
    const owner = createHash('sha256').update(c.base+'|'+(c.user.uid ?? c.user.id)).digest('hex').slice(0,20)
    this.dir = join(dir,'history',owner)
    privateDir(this.dir)
    this.memory = join(this.dir,'经验.md')
    this.statsFile = join(this.dir,'recent.json')
    this.recent = JSON.parse(read(this.statsFile,'[]'))
    this.board = c.board
    this.book = handbook(c.board,c)
    this.notes = read(this.memory,'')
    c.on('update',()=>{
      if (this.board !== c.board) {
        try { this.book = handbook(c.board,c); this.board = c.board }
        catch { this.log('重连后未能刷新百科') }
      }
      this.capture()
    })
    c.on('chat',m=>{
      if (this.code && c.room?.code===this.code && !this.done) this.write({at:c.now(),interaction:m.sticker || m.emote || '文字',mine:m.mine,piece:m.piece})
    })
  }
  info() {
    const {updates,release:latest} = rulesFor(this.c)
    const code = this.recent[0]?.code
    const review = /^[A-Z0-9]{6}$/.test(code) ? {code,text:read(join(this.dir,code+'.md'),'').split('[本局事件]')[0].trim()} : undefined
    const history=this.recent.slice(0,40).map(({code,won,forced,rounds,mode,worth,plots,income,rent,defense,tip,analysis,closing})=>
      ({code,won,forced,rounds,mode,worth,plots,income,rent,defense,tip,analysis,closing}))
    return {path:this.dir,notes:this.notes,review,history,entries:this.book.size,edition:latest.edition,version:latest.version,
      server:this.c.release?.version,updates:updates.slice(0,6).map(e=>({title:e.title,number:e.id,detail:e.changes[0]}))}
  }
  opening(talent,die) {
    // Shrink tiny samples towards this account's baseline for the same mode.
    const history = this.recent.filter(e=>!e.forced && e.mode===this.c.room.config.mode)
    const same = history.filter(e=>e.talent===talent && e.die===die)
    if (same.length<3) return null
    const baseline = history.filter(e=>e.won).length/history.length
    const wins = same.filter(e=>e.won).length
    return { games:same.length,wins,weight:(wins-same.length*baseline)/(same.length+5) }
  }
  context(observation) {
    const g = this.c.room.game
    const rules = retrieve(this.c,this.book,observation)
    const lines = this.notes.split('\n').filter(l=>l.startsWith('- '))
    const relevant = lines.filter(l=>/收租|免租/.test(l) && ['buy','upgrade','buyout'].includes(g?.phase) ||
      /快递|防御/.test(l) && (g?.parcels?.length || g?.phase==='defense'))
    const learned = this.recent.find(x=>!x.forced && x.mode===this.c.room.config.mode && x.analysis)?.analysis.lesson
    return {百科:rules,经验:compact([...new Set([learned,...relevant.slice(0,1),...lines].filter(Boolean))].slice(0,3).join(' '),260) || undefined}
  }
  write(row) {
    this.timeline?.add(row)
    try {
      appendFileSync(this.file,JSON.stringify(row)+'\n',{mode:0o600})
    } catch { this.log('无法写入本地对局记录，请检查可用空间') }
  }
  decision(record) {
    if (!this.file || !this.code || record.code!==this.code) return
    const {at,rev,phase,trigger,source,status,elapsed,choice,usage} = record
    this.write({at,rev,phase,trigger,source,status,elapsed,choice,usage,pricing:record.pricing,
      purpose:record.purpose,cancelReason:record.cancelReason,
      action:record.command && {action:record.command.action,item:record.command.item,value:record.command.value,starterItem:record.command.starterItem},
      spoke:!!record.sent})
  }
  begin(r) {
    if (!/^[A-Z0-9]{6}$/.test(r.code)) throw Error('房间号无效')
    this.code = r.code
    this.file = join(this.dir,r.code+'.jsonl')
    this.summary = join(this.dir,r.code+'.md')
    this.done = existsSync(this.summary)
    this.cursor = this.propertyCursor = 0
    this.revision = -1
    this.metrics = {income:0,rent:0,largest:0,parcel:0,tricks:0,defense:0}
    const resume=existsSync(this.file)
    this.timeline=resume ? null : new ReviewTimeline()
    if (resume && !this.done) {
      const row=lastSnapshot(this.file)
      if (!row) return
      this.cursor=row.cursor
      this.propertyCursor=row.propertyCursor ?? 0
      this.revision=row.rev
      this.metrics={...this.metrics,...row.metrics}
    }
  }
  capture() {
    const c=this.c,r=c.room,g=r?.game,me=c.me
    if (!r) { this.code=null; return }
    if (!g || !me) return
    try {
      if (this.code !== r.code) this.begin(r)
      if (this.done || r.rev < this.revision) return
      const seat = id => r.players.findIndex(p=>p.id===id)+1
      if (r.rev > this.revision) {
        const text = seatRedactor(r)
        const logs = (g.log||[]).slice(Math.max(0,this.cursor-(g.logOffset||0))).map(text)
        const properties = (g.propertyLog||[]).slice(Math.max(0,this.propertyCursor-(g.propertyOffset||0)))
          .map(({kind,amount,paid,tile,level,player,other,tax,business})=>({kind,amount,paid,tile,level,player:seat(player),other:seat(other),tax,business}))
        const m = this.metrics
        // The property stream includes deferred payments, even on resume.
        // Its net receipts can differ from the payer's immediate animation.
        const ledger=!!g.businessRules
        if (ledger) for (const e of properties) {
          if (e.kind!=='rent') continue
          if (e.player===seat(me.id)) m.income+=e.amount || 0
          if (e.other===seat(me.id)) {
            const paid=e.paid ?? e.amount ?? 0
            m.rent+=paid
            m.largest=Math.max(m.largest,paid)
          }
        }
        const cues = (g.cues || []).map(({kind,actor,target,from,to,amount,detail})=>{
          if (!ledger && kind==='rent' && actor===me.id) {
            m.rent+=amount||0
            m.largest=Math.max(m.largest,amount||0)
          }
          if (!ledger && kind==='rent' && target===me.id) m.income+=amount||0
          if (kind==='unbox' && actor===me.id) m.parcel+=amount||0
          if (kind==='gift') amount ??= 0
          if (['counter','snow','reflect'].includes(kind) && actor===me.id) m.defense++
          if (['magnet','swap','steal','tax','parcel','parcelPlus'].includes(kind)) m.tricks++
          return {kind,actor:seat(actor),target:seat(target),from,to,amount,detail:text(detail)}
        })
        this.cursor = Math.max(this.cursor,(g.logOffset||0)+(g.log?.length||0))
        this.propertyCursor = Math.max(this.propertyCursor,(g.propertyOffset||0)+(g.propertyLog?.length||0))
        this.write({at:c.now(),rev:r.rev,round:g.round,phase:g.phase,turn:g.phase==='settle'?undefined:g.turn+1,me:seat(me.id),logs,cues,properties,
          closing:closingFacts(r,me,c.release),reverse:reverseMove(r),turnUpkeep:g.turnUpkeep || undefined,rentBoostPct:g.rentBoostPct || undefined,
          tradeRetry:me.tradeRetryRound===g.round ? (me.tradeSent===g.round ? 'used' : 'granted') : undefined,
          players:r.players.map(p=>[p.piece,p.pos,p.cash,g.worth?.[p.id],p.out]),metrics:m,cursor:this.cursor,propertyCursor:this.propertyCursor})
        this.revision = r.rev
      }
      if (g.phase==='over') this.review(r,me)
    } catch { this.log('本地复盘写入失败，已保留游戏连接') }
  }
  reviewInput() {
    const row = this.recent[0]
    if (!this.done || !row || row.code!==this.code || row.forced || row.analysis) return
    const selected=this.timeline?.selected()
    if (!selected?.length) return
    return {我的席位:this.c.room.players.findIndex(p=>p.id===this.c.me.id)+1,模式:modeTitle(this.c.room.config),总轮数:row.rounds,
      获胜:row.won,终局净资产:row.worth,收租:row.income,付租:row.rent,终局决胜:row.closing,
      关键轮次:selected}
  }
  async prepareReview(signal) {
    // A restored game may span earlier app sessions. Stream the old timeline
    // only if a model review is requested, without blocking other players.
    const file=this.file
    if (!this.timeline && this.done && file && this.code && this.recent[0]?.code===this.code && !this.recent[0].analysis && !this.recent[0].forced) {
      const timeline=await ReviewTimeline.fromFile(file,signal)
      if (file!==this.file || signal?.aborted) return
      this.timeline=timeline
    }
    return this.reviewInput()
  }
  saveAnalysis(code,analysis) {
    const row=this.recent[0]
    if (!this.done || code!==this.code || row?.code!==code || row.forced || row.analysis || !analysis) return false
    this.save({...row,analysis})
    return true
  }
  review(r,me) {
    const g=r.game, m=this.metrics
    const row = {code:r.code,won:g.winners?.includes(me.id) || false,forced:!!r.forced,rounds:g.round,mode:r.config.mode,
      closing:closingFacts(r,me,this.c.release),
      talent:me.talent,die:me.die,worth:g.worth?.[me.id],plots:Object.values(g.plots||{}).filter(x=>x.owner===me.id).length,...m}
    row.tip = m.parcel ? '快递损失 '+m.parcel+'，到期前优先检查同格转移、磁铁和可防御目标。' :
      m.largest>=300 ? '单笔租金支出最高 '+m.largest+'，进入高租区域前检查免租卡与现金储备。' :
      m.income>m.rent ? '收租 '+m.income+'，高于租金支出 '+m.rent+'。优先评估同城第三块地与成对街区。' :
      row.plots<3 ? '终局持地 '+row.plots+' 块，前期可在留足现金后优先买空地。' :
      '终局持地 '+row.plots+' 块，收租 '+m.income+'。临近结算应按净资产比较升级与持有现金。'
    if (row.closing?.判胜依据 && row.closing.我的实付!=null) row.tip=closingLine(row.closing)+'。'
    row.fun = m.tricks ? '全桌有 '+m.tricks+' 次道具交锋，可围绕反转开玩笑，失利时鼓励对手。' :
      '场面平静时可以聊商店选择和路线，不必每次掷骰都接话。'
    this.save(row)
  }
  save(row) {
    const recent=[row,...this.recent.filter(x=>x.code!==row.code)].slice(0,40)
    const normal=recent.filter(x=>!x.forced)
    const wins=normal.filter(x=>x.won).length
    const best = new Map()
    for (const e of normal) {
      if (!e.talent || !e.die) continue
      const key = (talents[e.talent]?.[0]||e.talent)+'＋'+(diceTypes[e.die]?.[0]||e.die)
      const t = best.get(key) || {n:0,wins:0}
      t.n++
      t.wins+=Number(e.won)
      best.set(key,t)
    }
    const top = [...best].filter(([,v])=>v.n>=3).sort((a,b)=>b[1].wins/b[1].n-a[1].wins/a[1].n)[0]
    const header = '# 书册糕 · 对局经验\n\n- 近期正常结算 '+normal.length+' 局，胜 '+wins+' 局，胜率 '+percent(wins,normal.length)+'。样本仅供参考。\n'
    let md = header+(top?'- '+top[0]+' 曾经 '+top[1].n+' 局胜 '+top[1].wins+' 局，开局可结合候选比较。\n':'')+'- '+row.fun+'\n\n## 近期观察\n'
    for (const e of normal) {
      const line = '- '+(e.won?'胜':'负')+' · '+e.rounds+' 轮 · '+(e.analysis?.lesson || e.tip)+'\n'
      if (Buffer.byteLength(md+line)>MEMORY_BYTES) break
      md+=line
    }
    const a=row.analysis
    const detail=a ? '## 模型复盘\n\n**胜负转折**　'+a.turningPoint+'\n\n**有效打法**　'+a.strategy+
      '\n\n**改进空间**　'+a.improvement+'\n\n**下局经验**　'+a.lesson : '## 本地小结\n\n'+row.tip+'\n\n'+row.fun
    const bill=row.closing?.轮末账单
    const receipt=bill?.length?'## 终局决胜\n\n'+closingLine(row.closing)+'\n\n'+bill.map(x=>
      '- 第 '+x.席位+' 席 · 扣费前余额 '+x.扣费前现金+' · 净资产 '+x.扣费前净资产+' · 实收租金 '+x.实收租金+' · 实付 '+x.实付+
      (x.双骰?' · 加掷 '+x.双骰.map(pair=>pair.join(' + ')).join('，'):'')).join('\n')+'\n\n':''
    const report = '# 对局复盘 · '+row.code+'\n\n'+(row.forced?'提前结束':row.won?'获胜':'未获胜')+' · '+row.rounds+' 轮 · 净资产 '+row.worth+' · 持地 '+row.plots+' 块\n\n'+
      '本局收租 '+row.income+'，支付租金 '+row.rent+'，防御 '+row.defense+' 次。\n\n'+receipt+detail+'\n\n[本局事件](./'+row.code+'.jsonl)\n'
    writePrivate(this.statsFile,JSON.stringify(recent))
    writePrivate(this.memory,md)
    writePrivate(this.summary,report)
    this.recent=recent
    this.done = true
    this.notes = md
    this.log((a?'模型复盘':'本地复盘')+'已保存 · '+row.code+' · '+(row.won?'胜':'未胜'))
  }
}
