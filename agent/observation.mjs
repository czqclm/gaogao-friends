import { bankPrice, cost, lawyerReady, partner, rentInfo, shopPrice } from './headless.mjs'
import { choices, liveBoard, negotiating } from './menu.mjs'
import { closingFacts, finalePayments, giftWarning } from './finale.mjs'

const phases = {
  roll:'掷骰前选择道具或骰子', shop:'商店选购', path:'岔路选路', buy:'决定是否购买空地',
  buyout:'考虑收购', upgrade:'选择升级或拍卖', challenge:'挑战答题', chanceChoice:'机遇选择',
  prize:'选择奖励', defense:'等待防御', jailed:'考虑保释', auction:'等待竞价', ballot:'等待全桌投票',
  opening:'选择天赋和骰子', order:'公布顺序', moving:'棋子移动', result:'确认结算', chance:'展示机遇', over:'赛后交流'
}

export function parcels(r,release) {
  const g = r.game
  const instant = r.config?.mode==='last' && (!g?.finale?.start || finalePayments(release)==='immediate')
  return (g?.parcels || (g?.parcel ? [g.parcel] : [])).map(pkg=>{
    const seat=r.players.findIndex(o=>o.id===pkg.holder)
    const minimum=pkg.plus?500:200
    return {持有人席位:seat+1, 道具:pkg.plus?'恶作剧快递 Plus':'恶作剧快递',
      剩余行动数:pkg.actionsLeft, 到期轮次:pkg.expires, 本次行动已转手:!!pkg.passed,
      风险:instant && r.players[seat]?.cash<minimum?'当前现金不足 '+minimum+'，若此时引爆会立即出局':undefined}
  })
}

// A pending direction belongs to one seat. After rolling it belongs to the
// current movement, including stops for a path choice or a roadblock.
export function reverseMove(r) {
  const g = r.game, p = r.players[g?.turn]
  if (g?.reverse && g.steps > 0) return {状态:'反向移动',剩余步数:g.steps}
  if (g?.phase==='roll' && p?.reverseArmed) {
    return {状态:'下次掷骰反向',翻倍:g.double || undefined,遥控点数:p.remoteDice || undefined}
  }
}

export function observeWait(c, since) {
  const r = c.room, g = r?.game
  if (!g || r.paused || g.tradePrepareUntil || negotiating(c) || !phases[g.phase] || ['order','moving','result','chance','over'].includes(g.phase)) return
  const p = r.players[g.turn]
  const group = ['ballot','opening','auction'].includes(g.phase)
  // Only coach another live seat with an identifiable decision. Group
  // actions have no single addressee and may still be changing rapidly.
  if (group || !p || p.out || p.bot || p.auto || !p.online || p.id===c.user.id || c.managed?.(p.id)) return
  const remaining = Math.min(g.deadline || Infinity, g.endsAt || Infinity)-c.now()
  if (!Number.isFinite(remaining) || remaining < 1000) return
  const board = liveBoard(c)
  const report = {
    当前进程:phases[g.phase], 停留秒数:Math.floor((Date.now()-since)/1000),
    剩余秒数:Math.ceil(remaining/1000)
  }
  // Use the acting player's public menu only as evidence. Never pass their
  // commands, identifiers, or trade offers into our own action list.
  const s = {board,room:r,me:p,now:()=>c.now(),release:c.release,status:c.status,legacyBoard:c.legacyBoard}
  const menu = choices(s,{trades:false}).filter(o=>o.cmd)
  if (menu.length<2) return
  const tile = board.tiles[p.pos]
  report.行动人席位 = g.turn+1
  report.所在格 = tile.name
  const reverse = reverseMove(r)
  if (reverse) report.逆转未来 = reverse
  if (g.turnUpkeep>0) report.本轮生活费=g.turnUpkeep
  if (g.rentBoostPct>0) report.本轮租金涨幅=g.rentBoostPct
  report.本轮后续行动人数 = r.players.slice(g.turn+1).filter(o=>!o.out).length
  if (r.config.mode==='rounds') report.剩余完整轮数 = Math.max(0,r.config.rounds-g.round)
  const closing = g.closing?.[p.id]
  if (closing?.[g.phase]) report.终局预估 = closing[g.phase]
  if (g.phase==='buy' || g.phase==='buyout') {
    const purchase = menu.find(o=>o.cmd.action===g.phase)
    const owner = r.players.find(o=>o.id===g.plots?.[p.pos]?.owner)
    if (owner && lawyerReady(owner)) report.律师拦截 = true
    if (!purchase || report.律师拦截) {
      report.可购入 = false
    } else {
      const q = owner ? cost(g,p,g.quotes[p.pos].proceeds,tile) : {tax:0,total:bankPrice({g,p,board,release:c.release},tile)}
      const plot = {level:g.plots?.[p.pos]?.level ?? 0,business:g.plots?.[p.pos]?.business}
      const count = Object.entries(g.plots || {}).filter(([id,x])=>x.owner===p.id && board.tiles[id].city===tile.city).length
      report.购地 = {含税实付:q.total,税额:q.tax,买后现金:p.cash-q.total,净资产即时变化:q.tax ? -q.tax : 0,
        买后净资产:g.worth?.[p.id] == null ? undefined : g.worth[p.id]-q.tax,
        买后同城地数:count+1,能配对:g.plots?.[partner(tile)]?.owner===p.id,
        常规租金参考:rentInfo(tile,plot,p,g).rent}
    }
  }
  if (['challenge','prize','chanceChoice','defense','jailed'].includes(g.phase)) report.当前选项=menu.map(o=>o.label)
  if (g.phase==='path') report.路线与预计落点 = menu.map(o=>o.label)
  if (g.phase==='upgrade') report.经营选项 = menu.map(o=>o.label)
  if (g.phase === 'shop') {
    const allowed = new Set(menu.filter(o=>o.cmd.action==='shop').map(o=>o.cmd.item))
    if (g.turnUpkeep>0) report.预留生活费后现金=p.cash-g.turnUpkeep
    report.买得起的道具 = board.items.filter(it=>allowed.has(it.id)).map(it=>[it.name,shopPrice({room:r,g,p},it)])
  }
  if (g.phase === 'roll') {
    if (menu.some(o=>o.risk && o.cmd.action==='use' && o.cmd.item==='gift')) {
      report.福袋风险 = '福袋最多扣 300 金币。'+giftWarning(g,c.release)+'。'
    }
    report.可用道具与目标 = menu.filter(o=>o.cmd.action==='use').slice(0,12).map(o=>o.label)
    if (r.config.mode==='rounds') {
      const freeze = menu.filter(o=>o.cmd.item==='freeze').map(({cmd})=>{
        const left = report.剩余完整轮数 + Number(cmd.value>g.turn)
        const note = left===0 ? '已无后续常规行动，不建议冻结' :
          left===1 ? '仅剩一次常规行动，想限制其购地就要现在冻，等下轮再冻会错过' :
          '现在冻会限制其下次行动的购地、购物和交易'
        return '第'+(cmd.value+1)+'席：'+note
      })
      if (freeze.length) report.冻结时机 = freeze
    }
    report.本回合还可用牌上限 = Math.max(0,3-(g.itemsUsed||0))
    if (p.pick || g.rollOffer || g.finale?.canHold || !report.可用道具与目标.length) report.当前选项 = menu.map(o=>o.label)
    if (p.pick) report.当前进程 = '领取道具奖励'
    if (g.rollOffer) report.当前进程 = '决定是否重掷'
    const urgent = parcels(r,c.release).filter(x=>x.持有人席位===g.turn+1 && !x.本次行动已转手 &&
      x.剩余行动数>0 && x.剩余行动数<=r.players.filter(o=>!o.out).length)
    if (urgent.length) {
      const targets = menu.filter(o=>o.cmd.action==='use' && o.cmd.item==='magnet').map(o=>o.cmd.value+1)
      if (targets.length) {
        report.磁铁可选目标席位 = targets
        report.可提醒 = '恶作剧快递将在 '+Math.min(...urgent.map(x=>x.剩余行动数))+' 次行动后到期，可尝试用磁铁卡吸人同格转手。可能被防御，不能保证成功。'
      }
    }
  }
  return report
}

// A heartbeat or another seat reconnecting can create a new revision while
// the actual choices have not changed. Do not re-roll a probability then.
export function adviceKey(g,observation) {
  const {停留秒数,剩余秒数,...decision}=observation
  return JSON.stringify([g.round,g.phase,decision])
}

// Only use verifiable facts from the current actor's public choices.
// Urgent, unambiguous hints need no network round-trip.
export function quickHint(o) {
  const deal=o.购地
  if (o.磁铁可选目标席位?.length && o.可提醒) return '快递快到了！可以试试磁铁卡把人吸过来转手，小心被反制。'
  if (o.福袋风险) return o.福袋风险
  if (o.律师拦截) return '对方律师能拦截收购，先考虑跳过，别白花钱。'
  if (deal?.税额 && o.剩余完整轮数===0) return '收购要交'+deal.税额+'税，最后一轮先算算能不能回本。'
  return ''
}

export function localHint(o) {
  const immediate=quickHint(o)
  if (immediate) return immediate
  const deal=o.购地
  if (deal) {
    const cash='买后还剩'+deal.买后现金+'现金'
    if (o.本轮生活费 && deal.买后现金<=o.本轮生活费) return cash+'，这轮还要交'+o.本轮生活费+'生活费，先留够现金。'
    if (deal.买后同城地数===3) return '这块能凑齐同城三地，'+cash+'，可以考虑拿下。'
    if (deal.能配对) return '这块能配对，'+cash+'，先看够不够下次付租。'
    return cash+'，先比一下后面的租金再决定。'
  }
  if (o.路线与预计落点 && o.逆转未来) {
    if (o.路线与预计落点.some(label=>label.includes('（路障）'))) return '反向路上有路障，先看预计落点，留意可能提前停下的路线。'
    const left = o.逆转未来.剩余步数
    if (left===1) return '反向只剩一步，走机遇路线领道具，走挑战路线领 200 金币。'
    if (left===2) return '反向还剩两步，先经过奖励格，再停在抽卡格。选你想抽的那条路。'
    return '反向还有足够步数走出支路，先比较两条路线的收益和路障。'
  }
  if (o.冻结时机?.length===1) return o.冻结时机[0]
  const affordable=o.买得起的道具
  if (affordable?.length) {
    const budget=o.预留生活费后现金 ?? Infinity
    if (affordable.every(([,price])=>price>budget)) return '这轮要付 '+o.本轮生活费+' 金币生活费，先别买道具，留住现金。'
    const guard=affordable.find(([name,price])=>price<=budget && /免租|反弹|抵挡/.test(name))
    if (guard) return '想防一手，可以考虑'+guard[0]+'，价格是'+guard[1]+'。'
  }
  return ''
}

export function resultInfo(c) {
  const r = c.room, g = r.game
  const seat = id=>r.players.findIndex(o=>o.id===id)+1
  const winners = g.winners || []
  const ranking = g.ranking || []
  return {
    获胜席位:winners.map(seat), 我获胜:winners.includes(c.user.id), 我的净资产:g.worth?.[c.user.id],
    我的地产数:Object.values(g.plots || {}).filter(x=>x.owner===c.user.id).length,
    名次顺序:ranking.map(id=>({席位:seat(id),净资产:g.worth?.[id],出局:r.players[seat(id)-1]?.out})),
    终局决胜:closingFacts(r,c.me,c.release),
    关键收支:g.highlights?.[c.user.id]?.text
  }
}

export function finalMessage(summary) {
  if (summary.我获胜) return '拿下啦！'+(summary.我的地产数?'这局攒了'+summary.我的地产数+'块地，':'')+'大家打得真精彩 🎉'
  const winner = summary.获胜席位[0]
  return (winner ? '恭喜第'+winner+'席！' : '大家辛苦啦！')+'这局我还差点火候，下次再战 👏'
}
