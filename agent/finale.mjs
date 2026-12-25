// New room snapshots announce the payment window and quote valid deeds.
// A seat in the collective window need not be the most recent mover.
export function saleChoices({room,g,p,board,turn},manual) {
  const shared=g.phase==='settle'
  const fee=g.turnUpkeep
  if (room.config.mode!=='last' || !g.businessRules || p.rescueUsed ||
      !Number.isSafeInteger(fee) || fee<=0 || !Number.isSafeInteger(p.cash) ||
      p.cash<0 || p.cash>=fee || !Array.isArray(g.liquidation)) return []
  if (shared ? !g.finale?.start || !Array.isArray(g.finale.pending) || !g.finale.pending.includes(p.id) :
      g.phase!=='liquidate' || !turn) return []

  const menu=[],seen=new Set()
  for (const quote of g.liquidation) {
    const {tile,book,proceeds,loseBond}=quote || {}
    if (!Number.isSafeInteger(tile) || tile<=0 || seen.has(tile)) continue
    const t=board.tiles[tile],lot=g.plots?.[tile]
    if (t?.kind!=='land' ||
        lot?.owner!==p.id || !Number.isSafeInteger(book) || book<=0 ||
        !Number.isSafeInteger(proceeds) || proceeds<=0 || p.cash+proceeds<fee ||
        (lot.value>0 && lot.value!==book) || proceeds!==Math.floor(book/2)) continue
    const warning=loseBond?' · 失去'+(board.cities[t.city]?.name || '城市')+'羁绊':''
    seen.add(tile)
    menu.push({cmd:{action:g.phase,value:tile},score:10,
      label:'变卖'+t.name+' · 账面 '+book+' · 收回 '+proceeds+' · 交费余 '+(p.cash+proceeds-fee)+warning,
      ...(loseBond?{risk:true}:{})})
  }
  if (!menu.length) return []
  // Server order starts with the least expensive suitable deed. A player
  // may opt out explicitly. Never offer forfeiture to an unattended model.
  menu[0].score=15
  if (manual && (!shared || g.finale.canDecline)) {
    menu.push({label:'放弃变卖，本轮出局',cmd:shared?{action:'settle',value:0}:{action:'skip'},risk:true,score:-1})
  }
  return menu
}

// Project public evidence, never server seat IDs, raw past choices, or tokens.
export function closingFacts(r,p) {
  const g=r?.game,f=g?.finale
  if (!g || r.config?.mode!=='last' || !g.businessRules) return
  const seat=id=>r.players.findIndex(o=>o.id===id)+1
  if (g.phase==='over') {
    const b=f?.bill
    if (!b || b.round!==g.round || r.forced || !Number.isSafeInteger(b.fee) || b.fee<=0 ||
        !Array.isArray(b.rows) || b.rows.length<2 || b.rows.length>r.players.length) return
    if (b.byMerit && !['无其他欠款','净资产','累计实收租金','现金','同分双骰'].includes(b.basis)) return
    const rows=[]
    for (const x of b.rows) {
      const n=seat(x?.id)
      if (!n || rows.some(o=>o.席位===n) || ![x.cash,x.net,x.rent,x.paid].every(Number.isSafeInteger)) return
      const rolls=Array.isArray(x.rolls)?x.rolls.filter(pair=>Array.isArray(pair) && pair.length===2 &&
        pair.every(v=>Number.isInteger(v) && v>=1 && v<=6)):undefined
      rows.push({席位:n,扣费前现金:x.cash,扣费前净资产:x.net,实收租金:x.rent,实付:x.paid,双骰:rolls?.length?rolls:undefined})
    }
    const mine=rows.find(x=>x.席位===seat(p?.id))
    return {判胜依据:b.byMerit?b.basis:'唯一交清生活费',本轮生活费:b.fee,
      我的扣费前净资产:mine?.扣费前净资产,我的实付:mine?.实付,轮末账单:rows}
  }
  if (g.phase==='liquidate' && r.players[g.turn]?.id===p?.id && p) {
    return {阶段:'紧急变卖',还差:g.turnUpkeep-p.cash,规则:'每局一次，选一块能补足生活费的地。放弃会出局。'}
  }
  if (!f?.start) return f?.mayDefer && p && r.players[g.turn]?.id===p.id?{阶段:'可能进入决胜',规则:'如付不起且不能变卖补齐，等最后一位对手行动后一起交费。'}:undefined
  const joint=g.phase==='settle',pending=Array.isArray(f.pending)?f.pending:[]
  return {阶段:joint?'轮末统一结算':'终局决胜',进入轮次:f.start,
    我可收手:!!(p && r.players[g.turn]?.id===p.id && f.canHold && !joint),
    待变卖人数:joint?pending.length:undefined,
    本人待选择:joint && p?pending.includes(p.id):undefined,
    变卖已用:p?!!p.rescueUsed:undefined,
    规则:joint?'按公布的选项锁定一块地，所有人选好后一起交费。':
      '本轮每人一手。收手结束本次行动，仍需缴费。全员不足先比有无其他欠款，再看净资产、实收租金和现金。'}
}

export function closingLine(facts) {
  if (!facts) return ''
  if (facts.判胜依据) {
    const me=facts.我的实付==null?'':' · 我的扣费前净资产 '+facts.我的扣费前净资产+' · 实付 '+facts.我的实付
    return '决胜依据 · '+facts.判胜依据+me
  }
  if (facts.待变卖人数!=null) return (facts.本人待选择?'请选择变卖的地产':'等待全桌确认')+' · 还有 '+facts.待变卖人数+' 人待选'
  if (facts.阶段==='紧急变卖') return '生活费还差 '+facts.还差+'。'+facts.规则
  if (facts.阶段==='可能进入决胜') return facts.规则
  return '终局决胜 · 全桌行动后统一交费'+(facts.我可收手?'，可以收手跳过本次移动':'')
}
