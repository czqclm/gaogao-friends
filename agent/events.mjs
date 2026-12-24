// Only compare consecutive, live, committed snapshots. Seat numbers remain
// meaningful to the model; never send account IDs or invitation capabilities.
export function tableEvents(previous, room, board) {
  const before = previous?.game, g = room?.game
  if (!before || !g || previous.code !== room.code || room.rev <= previous.rev ||
      room.paused || previous.paused || ['opening','order','over'].includes(g.phase)) return []
  const seat = id => room.players.findIndex(p=>p.id===id)+1
  const who = id => seat(id) ? '第'+seat(id)+'席' : '玩家'
  const tile = id => board.tiles[id]?.name || '地块'
  const item = id => board.items.find(it=>it.id===id)?.name
  const events = []
  function add(kind,actor,target,text,priority=1,place) {
    events.push({kind,actor:seat(actor),target:seat(target),text,priority,place,round:g.round,rev:room.rev})
  }
  // A public quote is observable but does not indicate an actual transfer.
  // Do not spend a social reply on an unsigned offer, or expose its wire ID.
  const prior = new Set(before.trades?.map(x=>x.id))
  for (const bid of g.trades || []) {
    if (prior.has(bid.id) || !seat(bid.from) || !seat(bid.to)) continue
    const action = bid.history?.length ? '还价' : '公开报价'
    add('quote',bid.from,bid.to,who(bid.from)+'向'+who(bid.to)+action+'，等待答复',0)
  }
  // A published move is only a preview. Confirm its endpoint on arrival;
  // crossing a corner, fork or short lane with steps left isn't a landing.
  const dest = before.move?.at(-1)
  if (before.phase === 'moving' && dest != null && before.move.length === before.steps &&
      g.phase !== 'moving' && g.phase !== 'defense' && g.phase !== 'path' &&
      !g.cues?.some(e=>e.kind==='stopped') && seat(before.mover)) {
    const owner = before.plots?.[dest]?.owner
    const name = tile(dest)
    add('land',before.mover,owner,who(before.mover)+' 落在'+(owner ? who(owner)+'的' : '')+name,2,name)
  }
  for (const e of g.cues || []) {
    const {actor,target,kind,detail,amount=0} = e
    const a = who(actor), b = who(target), t = tile(e.to)
    if (!seat(actor)) continue
    switch (kind) {
      case 'incoming': add(kind,actor,target,a+' 对'+b+'使用'+(item(detail)||'道具')+'，等待防御，结果未定',0); break
      case 'rent': add(kind,actor,target,a+' 踩到'+tile(e.from)+'，向'+b+'支付租金 '+amount,5,tile(e.from)); break
      case 'waive': add(kind,actor,target,a+' 在'+t+'免去应付给'+b+'的租金 '+amount,4,t); break
      case 'property': add(kind,actor,target,a+' 花 '+amount+(target?' 从'+b+'手中买下':' 买入')+t,3,t); break
      case 'upgrade': add(kind,actor,null,a+' 把'+t+'升到 '+amount+' 级',3,t); break
      case 'gift': {
        let result = ''
        if (amount>0) result = '，获得 '+amount+' 金币'
        else if (amount<0 || detail==='loss') {
          result = amount<0 ? '，扣除 '+Math.abs(amount)+' 金币' : '，现金不足'
          if (room.players[seat(actor)-1].out) result += '，破产出局'
        } else if (detail==='empty') result = '，开出空福袋，现金不变'
        add(kind,actor,null,a+' 打开福袋'+result,amount>0 ? 2 : 1)
        break
      }
      case 'shop': add(kind,actor,null,a+' 花 '+amount+' 购买'+(item(detail)||'道具'),2,t); break
      case 'stopped': add(kind,actor,target,b+' 被'+a+'的路障拦在'+t,5,t); break
      case 'unbox': add(kind,actor,null,a+' 拆到恶作剧快递，损失 '+amount,5); break
      case 'intercept': add(kind,actor,target,a+' 的租金被'+b+'截留 '+amount,5); break
      case 'tax': add(kind,actor,target,a+' 对'+b+'使用征收卡，收取 '+amount,5); break
      case 'steal': case 'copy':
        add(kind,actor,target,a+' 从'+b+'手里'+(kind==='steal'?'偷到':'复制了')+(item(detail)||'一张道具'),5); break
      case 'counter': case 'reflect': case 'snow':
        add(kind,actor,target,a+(kind==='reflect'?' 反弹了':' 抵挡了')+b+'的'+(item(detail)||'道具'),5); break
      case 'trade': case 'deed': add(kind,actor,target,a+' 与'+b+'达成交易',4); break
      case 'duel': add(kind,actor,target,a+' 与'+b+'进行比点',3); break
      case 'parcel': case 'parcelPlus':
        add(kind,actor,target,a+(amount?' 将快递转给':' 寄出恶作剧快递给')+b,5); break
      default:
        if (item(kind)) add(kind,actor,target,a+(target?' 对'+b:'')+'使用'+item(kind),target?5:2)
    }
  }
  if (g.phase === 'result' && before.phase !== 'result' && g.card?.outcome) {
    add('card',g.card.playerId,null,who(g.card.playerId)+' · '+g.card.title+' · '+g.card.outcome,4)
  }
  // The log is a sliding window, with an absolute zero-based offset. Keep
  // actions without a cue (rolls, bids, route choices, rewards, votes, etc.).
  const offset = g.logOffset || 0
  const first = (before.logOffset || 0)+(before.log?.length || 0)-offset
  if (first >= 0 && first <= (g.log?.length || 0)) {
    for (let i=first;i<(g.log?.length || 0);i++) {
      const [actor,target] = g.logPlayers?.[i] || []
      const line = g.log[i]
      if (line) add('log',actor,target,line,g.phase==='defense'?0:1)
    }
  }
  return events
}

// The model and the private replay use seat labels. Remove links, invitation
// capabilities and obvious credential strings even if pasted into the chat.
export function seatRedactor(room) {
  const aliases = new Map()
  const remember = (p,alias) => {
    if (p.name) aliases.set(p.name,alias)
    if (typeof p.id==='string' && p.id.length>=6) aliases.set(p.id,alias)
  }
  for (const p of room.spectators || []) remember(p,'观众')
  room.players.forEach((p,i)=>remember(p,'第'+(i+1)+'席'))
  if (room.code) aliases.set(room.code,'本房间')
  const names = [...aliases.keys()].sort((a,b)=>b.length-a.length)
    .map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
  const matcher = names.length && new RegExp(names.join('|'),'gu')
  const secrets = /(?:https?:\/\/|www\.|[#?&](?:room|key)=|\bBearer\s+|\bsk-)[^\s]+|[\w.+-]+@[\w.-]+\.\w+/giu
  return value => {
    if (typeof value!=='string') return value
    const text=value.replace(secrets,'[已隐藏]')
    return matcher ? text.replace(matcher,name=>aliases.get(name)) : text
  }
}

export function seatNames(room,text) {
  return text.replace(/第([1-8])席/g,(match,n)=>room.players[n-1]?.name || match)
}

// Deterministic feedback is also available without an API key.
export function eventReply(event,style,room,self) {
  const person = n => room.players[n-1]?.id === self ? '我' : room.players[n-1]?.name || '这位朋友'
  const actor = person(event.actor), target = person(event.target)
  const tease = style === 'tease', place = event.place || '这里'
  const pair = (cheer,banter,sticker) => ({text:tease ? banter : cheer,sticker})
  switch (event.kind) {
    case 'rent': return pair(actor+'，这笔租金有点疼，下一把赚回来！',place+'的过路费，'+target+'收得真熟练！','wow')
    case 'land': return pair(actor+'到了'+place+'，祝有好运！',actor+'，'+place+'这站的打卡费贵吗？','hello')
    case 'property': case 'upgrade': return pair(actor+'在'+place+'又添家底了！',actor+'，'+place+'能给熟客打折吗？','praise')
    case 'waive': case 'reflect': case 'counter': case 'snow': return pair(actor+'，这手防得漂亮！',actor+'这手防御，让对面白忙活了！','praise')
    case 'unbox': return pair(actor+'，稳住，还有机会！',actor+'，这笔意外开销记账了吗？','oops')
    case 'stopped': case 'steal': case 'sendHospital': case 'sendJail': case 'tax': case 'freeze': case 'halve':
      return pair(target+'，稳住，下一轮找回场子！',actor+'这手操作，'+target+'怕是记在小本本上了！','wow')
    default:
      if (event.target) return pair('这波交手有意思，双方加油！','这桌的节目效果让你们包了！','wow')
      if (event.priority >= 2) return pair(actor+'，继续加油！',actor+'，这波有点东西！','praise')
      return null
  }
}
