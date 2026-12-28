// Commands, recipient IDs and offer tokens are bound to a specific revision.
// A model can only pick a numbered label from this local list.
import {
  active, bankPrice, buildPrice, buyoutsLeft, canPlayCard, cost, diceTypes, frozen, inventory,
  itemName, lawyerReady, ordinary, partner, preview, rollLabel, shopPrice, talents, talentReady, bailPrice, tax, tradesLeft, upgrades
} from './headless.mjs'
import { allCardsTradable, cardValue, comparison, newPricing, offerRange, publicPrice } from './trade.mjs'
import { iteration } from './roster.mjs'
import { quizView } from './quiz.mjs'
import { saleChoices } from './finale.mjs'

export const liveBoard = c => c.room.game?.gradedLand === false && c.legacyBoard ? c.legacyBoard : c.board
export const deadline = g => Math.min(g?.deadline || Infinity, g?.endsAt || Infinity, g?.tradePrepareUntil || Infinity)
export const publicMenu = menu => menu.map(({ label, risk }, i) => ({ choice:i+1, label, ...(risk && {risk}) }))

// Bind the menu slot to one incoming offer for the lifetime of this revision.
// An expired offer must never cause the same choice number to accept the next.
function incoming(c) {
  const r=c.room, p=c.me, g=r?.game
  if (!p || p.out || !g?.trades?.length || g.phase==='over') return
  const x=g.trades.find(o=>o.to===p.id)
  const now=r.paused ? r.pausedAt : c.now()
  if (x?.id && x.expires>now) return x
}

export function receivedTrade(c,x=incoming(c)) {
  if (!x) return
  const board=liveBoard(c), r=c.room
  const seat=id=>r.players.findIndex(o=>o.id===id)+1
  const terms=bid=>{
    const mine=bid.from===c.me.id
    return {报价席位:seat(bid.from),我收:basket(board,mine?bid.ask:bid.give),我付:basket(board,mine?bid.give:bid.ask),
      我方税:bid.bill?.[mine?0:1]?.fee,...publicPrice(c,x,bid)}
  }
  const now=r.paused ? r.pausedAt : c.now()
  return {发起席位:seat(x.initiator || x.from),剩余秒数:Math.max(0,Math.ceil((x.expires-now)/1000)),
    换地契约:x.deed,报价次数:1+(x.history?.length || 0),最新:terms(x),
    上次:x.history?.length ? terms(x.history.at(-1)) : undefined}
}

function basket(board,bag) {
  return [bag.cash && bag.cash + ' 金币', bag.item && itemName(board,bag.item),
    bag.plot && board.tiles[bag.plot]?.name].filter(Boolean).join(' + ')
}

export function publicTrades(c,{history=true}={}) {
  const r=c.room, g=r?.game
  if (!g?.trades?.length || g.phase==='over') return []
  const board=liveBoard(c), now=r.paused ? r.pausedAt : c.now()
  const seat=id=>r.players.findIndex(p=>p.id===id)+1
  const terms=(offer,x)=>({报价席位:seat(x.from),收件席位:seat(x.to),交付:basket(board,x.give),索取:basket(board,x.ask),
    报价方税:x.bill?.[0]?.fee,收件方税:x.bill?.[1]?.fee,...publicPrice(c,offer,x)})
  return g.trades.filter(x=>x.expires>now).map(x=>({
    发起席位:seat(x.initiator || x.from),剩余秒数:Math.ceil((x.expires-now)/1000),
    换地契约:!!x.deed,报价次数:(x.history?.length || 0)+1,最新:terms(x,x),
    上次:x.history?.length ? terms(x,x.history.at(-1)) : undefined,
    历史:history ? (x.history || []).map(bid=>terms(x,bid)) : undefined
  }))
}

function availableForTrade({room,g},p) {
  return p && !p.auto && !p.out && (p.online || p.bot) && !frozen(p) &&
    p.tradeDone!==g.round && !p.pick && !room.players.some(q=>q.pick?.from===p.id)
}
function transferable({room,g},p,n) {
  const lot=g.plots?.[n]
  return lot?.owner===p.id && g.quotes?.[n]?.price>0 && !active(p,lot.protectedUntil) &&
    !active(p,lot.sealedUntil) && !(lot.tradeAgain>g.round) &&
    !(room.players[g.turn]?.pos===n && ['upgrade','buyout'].includes(g.phase))
}

function asset(s,p,bag,deed,initiator) {
  const {plot=0,item=''}=bag
  if (deed && (!plot || item)) return
  if (plot && !transferable(s,p,plot)) return
  const card=item && s.board.items.find(it=>it.id===item)
  if (item && (!card || !p.items?.includes(item) || (!s.allCards && !ordinary(item)))) return
  const market=plot ? s.g.quotes[plot].price : 0
  const amount=card?.price || 0
  const value=market+(s.newPricing ? cardValue(amount,p.id,initiator) : Math.floor(amount/2))
  return {plot,item,market,value}
}

function price(s,peer,give,ask,deed,initiator=s.p.id) {
  const a=asset(s,s.p,give,deed,initiator), b=asset(s,peer,ask,deed,initiator)
  if (!a || !b || !(a.value+b.value) || a.item && a.item===b.item) return
  const fee=deed ? 0 : tax(s.g,s.p,b.plot,b.market)
  const theirs=deed ? 0 : tax(s.g,peer,a.plot,a.market)
  const fair=b.value-a.value
  const range=s.newPricing && offerRange(fair,s.p.cash-fee,peer.cash-theirs)
  if (s.newPricing && !range) return
  // Older hosts balance the final baskets instead of limiting the cash itself.
  function allowed(cash) {
    if (range) return Number.isSafeInteger(cash) && cash>=range.min && cash<=range.max
    if (!Number.isInteger(cash) || Math.abs(cash)>9999 || s.p.cash-cash<fee || peer.cash+cash<theirs) return false
    const left=a.value+Math.max(cash,0), right=b.value+Math.max(-cash,0)
    const gap=Math.abs(left-right)
    return gap<=100 && gap*5<=Math.min(left,right)
  }
  return {a,b,fee,theirs,fair,range,allowed}
}

function currentBill({g},x,quote) {
  const {a,b,fee,theirs,allowed}=quote
  if (x.give.cash && x.ask.cash || !allowed((x.ask.cash || 0)-(x.give.cash || 0))) return false
  return [b,a].every(({plot,market,value},i)=>{
    const bill=x.bill?.[i]
    if (bill?.value!=null && bill.value!==value+((i ? x.ask : x.give).cash || 0)) return false
    return bill?.fee===(i ? fee : theirs) && (!plot || bill.market===market &&
      bill.sale===Math.max(1,g.sales?.[plot] || 0) && (g.plots[plot].business || '')===(bill.business || ''))
  })
}

// Provide a compact selection of balanced deals. Counteroffers keep both
// baskets and the original deed, switch payer perspective and change price.
function proposal(s,peer,give,ask,deed,previous,quote=price(s,peer,give,ask,deed)) {
  if (!quote) return []
  const {a,b,allowed,fee,fair,range}=quote, seat=s.room.players.indexOf(peer)+1
  const old=previous && currentBill(s,previous,quote) ? (previous.ask.cash || 0)-(previous.give.cash || 0) : undefined
  const pack=({plot,item},cash)=>({plot,item,cash:Math.max(0,cash)})
  const candidates=[]
  function consider(cash) {
    if (cash===old || !allowed(cash) || candidates.some(x=>x.cash===cash)) return
    const extra={give:pack(a,cash),ask:pack(b,-cash),deed}
    const args={item:'offer',playerId:peer.id,extra}
    if (previous) args.nonce=previous.id
    const action = previous ? '还价' : s.p.tradeRetryRound===s.g.round ? '再报价（最后一次）' : '公开报价'
    const label=action+' · 第'+seat+'席'+(deed?' · 换地契约':'')+
      ' · 收 '+basket(s.board,extra.ask)+' / 付 '+basket(s.board,extra.give)+' · 税 '+fee+
      ' · 余 '+(s.p.cash-cash-fee)
    candidates.push({cash,label,args,pricing:range ? comparison(fair,cash) : undefined})
  }
  if (range) {
    // Offer the closest affordable price first. When replying, also offer
    // small adjustments, both non-warning boundaries and both legal extremes.
    consider(Math.min(range.max,Math.max(range.min,fair)))
    if (previous) {
      const step=Math.floor(Math.abs(fair)/5)
      for (const n of [fair-10,fair+10,fair-step,fair+step,range.min,range.max]) consider(n)
    }
    return candidates
  }
  consider(fair)
  if (previous) consider(fair-10)
  for (let d=1; d<=100 && !candidates.length; d++) {
    consider(fair-d)
    if (!candidates.length) consider(fair+d)
  }
  return candidates
}

function holdings(s,p) {
  const plots=Object.keys(s.g.plots || {}).map(Number).filter(n=>transferable(s,p,n))
  const items=[...new Set(p.items || [])]
  return {plots,items}
}

function starters(s,add,manual) {
  const {room,g,p}=s
  if (!s.turn || g.visit || p.tradeSent===g.round || !tradesLeft(g,p)) return
  const mine=holdings(s,p)
  const deed=canPlayCard(s) && p.items?.includes('deed')
  for (const peer of room.players) {
    if (peer.id===p.id || !availableForTrade(s,peer)) continue
    const {plots,items}=holdings(s,peer)
    const paired=n=>Number(g.plots[partner(s.board.tiles[n])]?.owner===p.id)
    plots.sort((a,b)=>paired(b)-paired(a) || g.quotes[a].price-g.quotes[b].price)
    // Keep property and contract examples separate from single-card sales.
    const offer=(give,ask,contract=false)=>{
      const [option]=proposal(s,peer,give,ask,contract)
      if (option) add(option.label,'trade',option.args,-1,undefined,option.pricing)
      return !!option
    }
    if (!plots.some(plot=>offer({},{plot}))) mine.plots.some(plot=>offer({plot},{}))
    if (plots.length && mine.plots.length) {
      plots.some(plot=>mine.plots.some(own=>offer({plot:own},{plot},!!deed)))
    }
    // Manual play can pick any held card on current servers. Bound model
    // prompts per seat and direction, counting only affordable proposals.
    const limit=s.allCards ? (manual ? Infinity : 3) : 1
    function cards(ids,buy) {
      let count=0
      for (const item of ids) {
        if (!item) continue
        const added=buy ? offer({},{item}) : offer({item},{})
        if (added && ++count===limit) break
      }
      return count
    }
    const buying=cards(items,true)
    if (!buying || s.newPricing) cards(mine.items,false)
  }
}

const dealPhases=new Set(['roll','path','buy','buyout','upgrade','shop'])

// A protected turn resumes only when the server sends the next revision.
// Expiry on our local clock must not repurpose a stale action button.
export function negotiating(c) {
  const r=c.room, g=r?.game
  if (iteration(c.release)<73 || !g || g.rollOffer || g.visit || !dealPhases.has(g.phase)) return false
  const current=r.players[g.turn]?.id
  return !!current && !!g.trades?.some(bid=>(bid.initiator || bid.from)===current)
}

function tradeMenu(s,menu,manual) {
  const {room,g,p,now}=s
  if (g.rollOffer || !dealPhases.has(g.phase) && !(g.phase==='moving' && s.legacyTrade)) return
  const cutoff=g.endsAt ? g.endsAt-30000 : Infinity
  const open=now<cutoff && !(room.config.mode==='rounds' && g.round>=room.config.rounds) &&
    availableForTrade(s,p)
  const main=menu.length>0
  function add(label,action,args,score,expires=cutoff,pricing) {
    if (pricing) label+=' · 建议补差 '+pricing.建议补差+(pricing.价格风险?' · '+pricing.价格风险:'')
    menu.push({label,cmd:{action,...args},score,expires,pricing,risk:!!pricing?.价格风险})
  }
  if (open && !s.held && (manual || main)) starters(s,add,manual)
  // Keep slots stable within a revision, even when a timer expires before
  // the next snapshot. A later offer may never inherit an expired button.
  if (now>=cutoff) return
  const offers=(g.trades || []).filter(x=>x.to===p.id || x.from===p.id)
  for (const x of offers) {
    if (!x.id || x.expires<=now) break
    const expires=Math.min(x.expires,cutoff)
    const incoming=x.to===p.id
    const peer=room.players.find(q=>q.id===(incoming ? x.from : x.to))
    if (!peer) continue
    const give=incoming ? x.ask : x.give, ask=incoming ? x.give : x.ask
    const seat=room.players.indexOf(peer)+1
    const label=' · 第'+seat+'席'+(x.deed?' · 换地契约':'')+' · 收 '+basket(s.board,ask)+' / 付 '+basket(s.board,give)+
      ' · 税 '+(x.bill?.[incoming?1:0]?.fee ?? '待核对')
    const cancel={item:'cancel',nonce:x.id}
    if (!incoming) {
      if (manual) {
        const own = (x.initiator || x.from)===p.id
        const current = own && s.turn && s.held && p.tradeSent===g.round
        const note = !current || !s.retrySupported ? '' : p.tradeRetryRound===g.round
          ? '（本回合不能再发）' : '（本回合可再发一次）'
        add((own?'撤回报价':'撤回还价')+note+label,'trade',cancel,-1,expires)
      }
      continue
    }
    add('拒绝交易'+label,'trade',cancel,main?-1:1,expires)
    const initiator=room.players.find(o=>o.id===(x.initiator || x.from))
    if (!open || !availableForTrade(s,peer) || !initiator || !tradesLeft(g,initiator) ||
        x.deed && !initiator.items?.includes('deed')) continue
    const quote=price(s,peer,give,ask,x.deed,initiator.id)
    if (!quote) continue
    if (currentBill(s,x,quote)) {
      const pricing=s.newPricing ? comparison(quote.fair,(give.cash || 0)-(ask.cash || 0)) : undefined
      add('接受交易'+label,'trade',{item:'accept',nonce:x.id},-1,expires,pricing)
    }
    for (const offer of proposal(s,peer,give,ask,!!x.deed,x,quote)) add(offer.label,'trade',offer.args,-1,expires,offer.pricing)
  }
}

// Prefer flexible starters. A parcel that cannot mature in a short game
// stays available to the human and model, but ranks last for local play.
function starterScore(id,config) {
  if (!id) return 0
  if (config.mode==='rounds' && config.rounds<=(id==='parcelPlus'?5:id==='parcel'?3:0)) return -2
  if (['remote','reflect','counter','guard'].includes(id)) return 3
  if (['gift','tax','steal','copy','boots','double','reroll','summon','sendHospital','parcelPlus'].includes(id)) return 2
  if (['shuffle','deed','downgrade','rally','forceAuction','cleanse'].includes(id)) return 0
  return 1
}

export function choices(c,{manual=true,trades=true}={}) {
  const r = c.room, g = r?.game, p = c.me, now = c.now()
  const menu = []
  if (c.status !== 'online' || !p?.online || p.bot || p.auto || p.out || (c.user?.id && c.user.id!==p.id) || !r?.players.some(o=>o.id===p.id) || r.paused || !g ||
      g.phase === 'over' || now >= deadline(g)) return menu
  const board = liveBoard(c), t = board.tiles[p.pos], x = g.plots?.[p.pos]
  const version=iteration(c.release)
  const s = { board, release:c.release, room:r, g, p, now, turn:r.players[g.turn]?.id===p.id,
    held:negotiating(c), retrySupported:version>=85, legacyTrade:version===72,
    newPricing:newPricing(c), allCards:allCardsTradable(c) }
  const add = (label, action, args = {}, score = 0, risk = false) =>
    menu.push({ label, score, ...(risk && {risk}), cmd:action ? { action, ...args } : null })
  const locked = frozen(p)
  const skip = () => add('放弃本次操作', 'skip', {}, 1)
  // The last ordinary landing can draw a personal bill. On shared turns
  // the number is an estimate because rent or other effects may follow.
  const spend = (label,action,args,score,cost) => {
    if (!g.businessRules || !upkeep || !Number.isFinite(cost) || g.visit || g.steps>0 || g.waiting?.length) {
      add(label,action,args,score)
      return
    }
    const left=p.cash-cost-upkeep
    const hint=left<0?'生活费差 '+(-left):'预留生活费后余 '+left
    add(label+' · '+hint+(g.finale?.start?'（轮末结算）':''),action,args,score,left<0)
  }
  const dieName = id => (diceTypes[id] || [id]).join(' · ')
  // Use the room's announced charge, including on older hosts. It affects
  // local preferences only. A player can still choose any affordable move.
  const upkeep = r.config.mode === 'last' ? g.turnUpkeep || 0 : 0
  const retain = r.config.mode === 'last' ? 500 + upkeep : 180
  if (g.phase==='liquidate' || g.phase==='settle') return saleChoices(s,manual)
  if (g.phase === 'opening') {
    if (!g.opening?.[p.id] || g.opening[p.id].rolls?.length) return []
    // Old hosts, including previously dealt saves, have no item draft.
    const starters=p.itemOffers?.length ? p.itemOffers : [undefined]
    for (const [value, id] of (p.talents?.length ? p.talents : ['默认']).entries()) {
      for (const item of p.diceOffers?.length ? p.diceOffers : Object.keys(diceTypes)) {
        const talent = talents[id]?.[0] || id
        const record = c.journal?.opening(id,item)
        const hint = record ? ' · 同模式 '+record.games+' 局 '+record.wins+' 胜' : ''
        const score=(['rich','architect','banker'].includes(id) ? 4 : 0) + (item === 'steady' ? 2 : 0)+(record?.weight || 0)
        for (const starterItem of starters) {
          const die=starterItem ? diceTypes[item]?.[0] || item : dieName(item)
          const card=starterItem ? ' · '+itemName(board,starterItem) : ''
          add(talent+' · '+die+card+hint, 'openingRoll',
            {item,value,...(starterItem ? {starterItem} : {})},score+starterScore(starterItem,r.config))
        }
      }
    }
  } else if (g.phase === 'ballot') {
    if (g.ballot && !g.ballot.voted?.[p.id]) {
      const greed = g.ballot.kind === 'greed'
      if (!greed || r.config.mode !== 'last' || p.cash >= 100) add(greed ? '打开宝箱' : '红箱', 'ballot', {value:g.round, piece:1})
      add(greed ? '不开宝箱' : '蓝箱', 'ballot', {value:g.round, piece:2}, 1)
    }
  } else if (g.phase === 'auction') {
    const a = g.auction
    if (a && !locked && ![a.sellerId, a.bidderId].includes(p.id)) {
      const price=a.price+(a.bidderId ? 50 : 0)
      const total=price+tax(g,p,a.tileId,price)
      if (p.cash >= total) {
        const market = g.quotes[a.tileId]?.price
        add('竞拍 ' + board.tiles[a.tileId].name + ' · 出价 ' + price + ' 含税 ' + total + ' 市价 ' + market,
          'bid', {value:price}, total <= market && p.cash - total >= retain ? 4 : 0)
        add('暂不跟价', null, {}, 1)
      }
    }
  } else if (s.turn && !s.held) {
    switch (g.phase) {
      case 'roll':
        if (p.pick) {
          p.pick.items.forEach((id,value) => add('领取 ' + itemName(board,id), 'pickReward', {value}))
        } else if (g.rollOffer) {
          add('保留 ' + g.rollOffer + ' 点', 'keep', {}, g.rollOffer > 2 ? 2 : 0)
          if (!p.blockReturn) add('重掷一次', 'rethrow', {}, 1)
        } else {
          if (g.businessRules && r.config.mode==='last' && upkeep>0 && g.finale?.start && g.finale.canHold && !g.visit && !g.itemsUsed) {
            const reserve=p.cash-upkeep
            const alone=reserve>=0 && r.players.every(other=>other.id===p.id || other.out || other.cash<upkeep)
            add('收手 · 结束本回合，'+(reserve<0?'按当前现金还须变卖':'按现有现金交费余 '+reserve),'hold',{},alone?24:2,manual || reserve<0)
          }
          add(rollLabel(s), 'roll', {}, 10)
          if (Math.floor(p.walked / 48) > (p.changedLap || 0)) {
            for (const item of Object.keys(diceTypes)) if (item !== (p.die || 'normal')) add('换骰 · ' + dieName(item), 'changeDie', {item})
          }
          inventory(s,add,{manual,version})
        }
        break
      case 'path':
        for (const value of [0,1]) {
          const n = t.city*2+value, route = g.routes?.[n]
          const stop = preview(s,g.steps,value)
          add([g.reverse && '反向',value ? '挑战' : '机遇',route?.name,route?.detail,'预计到 ' + stop].filter(Boolean).join(' · '),
            'path', {value}, n === g.featured ? 5 : 0)
        }
        break
      case 'buy':
      case 'buyout': {
        const empty = g.phase === 'buy'
        const seller=r.players.find(o=>o.id===x?.owner)
        const price=g.quotes?.[p.pos]?.proceeds
        const total=empty ? bankPrice(s,t) : price && cost(g,p,price,t).total
        const lawyer=!empty && lawyerReady(seller)
        const available=empty ? !x?.owner : price>0 && seller && seller.id!==p.id &&
          !active(seller,x.protectedUntil) && buyoutsLeft(g,p) && !(p.buyoutRound>g.round) && g.news!=='crackdown'
        if (!locked && p.cash>=total && available) {
          spend((empty ? '买入 ' : '收购含税 ') + t.name + ' · ' + total + (lawyer ? ' · 律师拦截' : ''),
            g.phase, {}, !lawyer && p.cash-total >= (empty ? retain : retain+500) ? 4 : 0,lawyer?undefined:total)
        }
        skip()
        break
      }
      case 'upgrade': {
        for (const {label,text} of upgrades(s,p.pos)) {
          const amount=buildPrice(s,t)
          spend('升级 ' + label,'upgrade',{text},p.cash-amount>=retain?4:0,amount-(talentReady(p,'architect')?60:0))
        }
        if (x?.owner===p.id && g.quotes?.[p.pos]?.price) {
          add('拍卖 ' + t.name + ' · 起拍 ' + Math.ceil(g.quotes[p.pos].price/2), 'auction')
        }
        skip()
        break
      }
      case 'shop':
        for (const it of board.items) {
          const price = shopPrice(s,it)
          if (!locked && price <= p.cash) spend(it.name + ' · ' + price + ' · ' + it.desc, 'shop', {item:it.id},
            price <= 180 && p.cash-price-upkeep > 900 && (p.items?.length || 0) < 3 && ['guard','steal','counter'].includes(it.id) ? 2 : 0,price)
        }
        skip()
        break
      case 'prize': case 'challenge': case 'chanceChoice': {
        if (g.card?.playerId && g.card.playerId!==p.id) break
        const quiz=quizView(g.card)
        for (const [i,o] of (g.card?.choices || []).entries()) {
          add(quiz?.options[i] || [o.label,o.detail].filter(Boolean).join(' · '),'choose',{value:o.value},2)
        }
        if (quiz?.skip) add(quiz.skip,'skip',{},1)
        else skip()
        break
      }
      case 'defense':
        if (p.spirit === 'snow') add('雪精灵抵挡', 'defend', {item:'snow'}, 4)
        for (const item of ['reflect','counter']) if (p.items?.includes(item)) add(itemName(board,item), 'defend', {item}, 3)
        add('承受本次效果', 'defend', {item:'pass'})
        break
      case 'jailed':
        if (p.jailed && !p.hospital) {
          if (p.cash >= bailPrice(g)) add('保释 · ' + bailPrice(g), 'bail', {}, 2)
          add('停一回合','skip')
        }
        break
      case 'result':
        if (g.card?.playerId === p.id) add('确认结算', 'ack')
    }
  }
  if (trades && (version ?? 72)>=72) tradeMenu(s,menu,manual)
  return menu
}
