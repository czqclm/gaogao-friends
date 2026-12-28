// Work only on a copy of the seat-redacted observation. The UI and local replay
// keep the original snapshot. Never look up identities or commands here.
function table(rows,fields) {
  if (!rows?.length) return
  const columns = fields.filter(key=>rows.some(row=>row[key] != null))
  const values = rows.map(row=>columns.map(key=>row[key]))
  return {列:columns,行:values}
}

function players(rows) {
  return table(rows,['席位','棋子','现金','净资产','位置','手牌','天赋','骰子','精灵','羁绊','出局','本轮生活费','生活费'])
}

function recent(input,social) {
  const chats = input.最近聊天
  if (!chats?.length) return []
  // An incoming message may have been followed by unrelated automated replies.
  const target = social.replySeq == null ? -1 : chats.findIndex(m=>m.序号===social.replySeq)
  if (target>=0) return chats.slice(Math.max(0,target-2),target+1)
  if (input.本次关注 || social.replySeq != null) return []
  return chats.slice(-2)
}

function knowledge(book) {
  if (!book) return
  const {相关规则,相关更新} = book
  // Exclude the latest announcement title regardless of relevance. The
  // journal separately retrieves the update that concerns this decision.
  return {相关规则,相关更新}
}

function analysis(input) {
  const {我的席位,模式,总轮数,获胜,终局净资产,收租,付租,关键轮次} = input
  // Preserve every selected round and the order of its events. Only abbreviate
  // the journal's repeated, machine-generated accounting text.
  const rounds = 关键轮次.map(row=>({...row,主要事件:row.主要事件?.replace(
    /本次结算净资产([+-]\d+)，领先差(-?\d+)/g,'净资$1，差$2')}))
  return {我的席位,模式,总轮数,获胜,终局净资产,收租,付租,...(input.终局决胜 && {终局决胜:input.终局决胜}),
    关键轮次:table(rounds,['轮','起始净资产','净资产','领先差','最低领先差','最高领先差','主要事件'])}
}

function idle(input) {
  const report = input.空闲观察
  const actor = report?.行动人席位
  const others = input.玩家?.filter(p=>p.席位!==actor)
  // Other players' cards/locations matter for targeting, not a purchase.
  const targets = input.阶段==='roll' && (report?.可用道具与目标?.length || report?.磁铁可选目标席位?.length)
  return {
    空闲观察:report, 行动人:input.玩家?.find(p=>p.席位===actor),
    其他席位:targets ? players(others) : table(others,['席位','净资产','出局']),
    生活费:input.生活费, 本轮生活费:input.本轮生活费, 本轮租金涨幅:input.本轮租金涨幅, 终局决胜:input.终局决胜,
    快讯:input.快讯, 恶作剧快递:input.恶作剧快递?.length ? input.恶作剧快递 : undefined,
    落点:input.落点, 剩余步数:input.剩余步数, 防御:input.防御, 卡片:input.卡片,
    地产:input.地产?.length ? input.地产 : undefined, 百科:knowledge(input.百科), 经验:input.经验
  }
}

function strategy(input) {
  const {恶作剧快递,剩余步数,快讯,地产,落点,议价期间保留主行动,公开报价,收到报价,经营,防御,天赋候选,移动骰候选,道具候选,卡片} = input
  // The ledger and the event feed overlap. Keep the latest evidence once,
  // without trimming the card itself (which may contain a multi-step puzzle).
  const updates = input.动态?.slice(-2) || []
  const extra = input.全桌事件?.findLast(e=>e.事件!==input.本次关注 && !updates.includes(e.事件))
  return {
    百科:knowledge(input.百科), 经验:input.经验, 玩家:players(input.玩家),
    逆转未来:input.逆转未来,
    恶作剧快递:恶作剧快递?.length ? 恶作剧快递 : undefined, 剩余步数, 快讯,
    地产:地产?.length ? 地产 : undefined, 落点, 议价期间保留主行动, 公开报价, 收到报价, 经营, 防御, 天赋候选, 移动骰候选, 道具候选, 卡片,
    可交易道具:input.可交易道具, 交易定价:input.交易定价, 交易准备:input.交易准备, 交易准备剩余秒数:input.交易准备剩余秒数,
    生活费:input.生活费, 本轮生活费:input.本轮生活费, 本轮租金涨幅:input.本轮租金涨幅, 终局决胜:input.终局决胜,
    动态:updates.length ? updates : undefined, 近期事件:extra
  }
}

export function compactState(state,count,social,config) {
  const input = JSON.parse(state)
  // Connection tests and the resident lobby picker already supply minimal
  // inputs, without room observations or chat.
  if (social.task==='review' && Array.isArray(input.关键轮次)) return {data:analysis(input)}
  if (!input.阶段 && !input.空闲观察 && !input.赛后 && !input.本次关注) return {data:input}
  const {我是第几席,阶段,轮次,当前席位,本次关注,赛后} = input
  const 模式 = input.模式?.title || input.模式
  if (social.task==='finish') return {data:{我是第几席,模式,轮次,赛后}}
  const data = {我是第几席,模式,轮次,阶段,当前席位}
  if (social.task==='idle') return {data:{...data,...idle(input)}}

  if (count) {
    // Keep the original public choice numbers, labels and any risk/pricing
    // information, even when a trading menu is large.
    data.选项 = input.选项
    Object.assign(data,strategy(input))
  } else if (阶段==='lobby') data.人数 = input.玩家?.length
  else if (!本次关注) {
    data.玩家 = table(input.玩家,['席位','棋子','现金','净资产','位置','出局'])
    data.最近动态 = input.动态?.at(-1)
  }

  if (social.chat || social.sticker) {
    data.本次关注 = 本次关注
    if (config.readChat) {
      const messages = recent(input,social)
      if (messages.length) {
        data.最近聊天 = messages
        return {data,seenSeq:messages.map(m=>m.序号).filter(Number.isSafeInteger)}
      }
    }
  }
  return {data}
}
