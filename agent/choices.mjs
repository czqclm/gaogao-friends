import { seatRedactor } from './events.mjs'
import { pieces } from './roster.mjs'
import { talents, diceTypes, spirits, rulesFor, rentInfo } from './headless.mjs'
import { parcels, resultInfo, reverseMove } from './observation.mjs'
import { liveBoard, negotiating, publicMenu, publicTrades, receivedTrade } from './menu.mjs'
import { allCardsTradable, newPricing } from './trade.mjs'
import { modeTitle } from './gui/rules.js'
import { quizView } from './quiz.mjs'
import { closingFacts } from './finale.mjs'
export { choices, deadline, publicMenu, publicTrades, receivedTrade } from './menu.mjs'

export function situation(c, menu, social, focus, observation) {
  const r = c.room, g = r.game, p = c.me, board = liveBoard(c)
  const rules=rulesFor(c)
  const seat = id => r.players.findIndex(o => o.id === id)+1
  const item = id => board.items.find(x => x.id === id)?.name || id
  const card = g?.card
  const quiz = quizView(card)
  const actor = observation?.行动人席位 ? r.players[g.turn] : p
  const t = board.tiles[actor.pos]
  const passive = !menu.length && (observation || focus)
  const trading = menu.some(o=>o.cmd?.action==='trade')
  // A room retains its inactive settings too. In elimination mode the
  // unused rounds=25 value must not look like a second end condition.
  const {mode,minutes,rounds,seconds} = r.config
  const config = {mode,seconds,title:modeTitle(r.config)}
  if (mode==='time') config.minutes=minutes
  if (mode==='rounds') config.rounds=rounds
  const project = {
    ...(!passive || observation ? c.journal?.context(observation) : {}),
    我是第几席:seat(p.id), 模式:config, 阶段:g?.phase || 'lobby', 轮次:g?.round,
    空闲观察:observation, 恶作剧快递:parcels(r,c.release), 赛后:g?.phase==='over' ? resultInfo(c) : undefined,
    逆转未来:passive ? undefined : reverseMove(r),
    当前席位:g && g.phase!=='settle' ? g.turn+1 : undefined, 剩余步数:g?.steps, 快讯:board.news?.find(x => x.id === g?.news)?.detail,
    玩家:r.players.map(o => ({
      席位:seat(o.id), 棋子:pieces[o.piece], 出局:o.out || undefined, 现金:o.cash, 净资产:g?.worth?.[o.id], 位置:board.tiles[o.pos]?.name,
      手牌:o.items?.map(item), 天赋:talents[o.talent]?.[0], 骰子:diceTypes[o.die]?.[0], 精灵:spirits[o.spirit]?.[0],
      羁绊:o.bonds?.map(n => board.cities[n]?.name)
    })),
    地产:Object.entries(g?.plots || {}).filter(([id])=>!passive || board.tiles[id].city===t.city).map(([id,x]) => {
      const tile = board.tiles[id], owner = r.players[seat(x.owner)-1]
      return [board.cities[tile.city]?.name,tile.name,seat(x.owner)+'席',x.level+1+'级',owner && rentInfo(tile,x,owner,g).rent+'租']
    }),
    落点:g && [board.cities[t.city].name,t.name,t.rents],
    本轮生活费:g?.turnUpkeep || undefined,
    终局决胜:closingFacts(r,p,c.release),
    本轮租金涨幅:g?.rentBoostPct || undefined,
    交易准备剩余秒数:g?.tradePrepareUntil ? Math.max(0,Math.ceil((g.tradePrepareUntil-(r.paused?r.pausedAt:c.now()))/1000)) : undefined,
    议价期间保留主行动:negotiating(c) || undefined,
    可交易道具:trading ? (allCardsTradable(c)
      ? '全部手牌均可买卖，每方至多一张。买卖换地契约不启动换地。' : '仅普通道具') : undefined,
    交易定价:trading ? (newPricing(c)
      ? '按最初发起人卖出道具标价的70%、买入130%，还价不变。地产按市价，低估值方补差，等值不补。可报建议补差的50%～150%，偏离超过20%有风险，另算税费。'
      : '旧版按道具标价的一半估值，成交价差最多为较低估值的20%，且不超过100。') : undefined,
    公开报价:passive || !g?.trades?.length ? undefined : publicTrades(c,{history:false}),
    收到报价:passive ? undefined : receivedTrade(c),
    经营:g && !passive ? {本回合已用道具:g.itemsUsed,剩余普通收购:rules.buyoutsLeft(g,p),剩余自由交易:rules.tradesLeft(g,p),本轮已发起:p.tradeSent===g.round || p.tradeRetryRound===g.round,本轮已成交:p.tradeDone===g.round,移动骰:p.die && diceTypes[p.die],
      本回合重报:p.tradeRetryRound===g.round ? (p.tradeSent===g.round ? '已用完' : '已撤回首笔，最多再发起一次，以当前选项为准') : undefined,
      升级抵扣:p.buildCredit,购物抵扣:p.shopCredit,减半:p.halve,遥控:p.remoteDice,翻倍:g.double,加步:g.boost} : undefined,
    防御:g?.defense && item(g.defense.item),
    天赋候选:g?.phase==='opening' ? p.talents?.map(id => talents[id]) : undefined,
    移动骰候选:g?.phase==='opening' && p.itemOffers?.length ? p.diceOffers?.map(id=>diceTypes[id]) : undefined,
    道具候选:g?.phase==='opening' && p.itemOffers?.length ? p.itemOffers.map(id=>{
      const card=board.items.find(it=>it.id===id)
      return [item(id),card?.desc]
    }) : undefined,
    卡片:quiz ? {名称:quiz.title,题材:quiz.topic,难度:quiz.level,题目:quiz.prompt,奖惩:quiz.stakes} :
      card && [card.title,card.description,c.memory,card.prompt,card.lastChoice,card.dice,card.reward,card.penalty],
    动态:g?.log?.slice(passive?-2:-5),
    全桌事件:c.table?.slice(passive?-2:-8).map(e=>({轮次:e.round,事件:e.text})),
    本次关注:focus?.text,
    最近聊天:social ? c.chats.slice(-12).map(x => ({
      序号:x.seq, 来源:x.mine?'我':x.bot?'人机':'玩家',
      棋子:pieces[x.piece], 发言人:x.mine?'我':r.players.some(o=>o.name === x.name) ? x.name : '观众',
      类型:x.sticker?'表情':x.emote?'棋子动作':'文字', 内容:x.text, 标识:x.sticker || x.emote
    })) : undefined,
    选项:publicMenu(menu)
  }
  // Display names may equal account names. Use seat aliases in model input.
  const redact = seatRedactor(r)
  return JSON.stringify(project, function(field,v) {
    if (typeof v !== 'string' || field==='棋子' || this===config) return v
    return redact(v)
  })
}
