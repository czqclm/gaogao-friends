import { Game, servers, gameURL, parseRoom, login, logout } from './game.mjs'
import { pieces, roster, stickerLabels, freePiece, signatures, gestureMenu } from './roster.mjs'
import { roomConfig } from './gui/rules.js'
import { Pilot, play } from './pilot.mjs'
import { choices, publicMenu, situation, deadline, publicTrades, receivedTrade } from './choices.mjs'
import { decide, listModels, emptyUsage, metered } from './model.mjs'
import { liveBoard } from './menu.mjs'
import { Resident } from './resident.mjs'
import { Journal } from './journal.mjs'
import { allowsNoKey, normalizeEndpoint, normalizeProtocol } from './gui/capabilities.js'

// Project only the names and levels for the seat panel. Neither raw owner
// identifiers nor sale information are needed by this UI.
function estates(board,game,player) {
  if (!game?.plots || !board?.cities) return []
  const groups = board.cities.map(({name},city)=>({
    city:name, plots:[],
    bond:!player.out && (Array.isArray(player.bonds) ? player.bonds.includes(city) : player.bond===city)
  }))
  for (const [id,lot] of Object.entries(game.plots)) {
    const tile = board.tiles[id]
    if (lot?.owner===player.id && tile?.kind==='land') {
      groups[tile.city]?.plots.push({name:tile.name,level:(lot.level ?? 0)+1})
    }
  }
  return groups.filter(group=>group.plots.length)
}

export class Controller {
  constructor(settings,fleet) {
    this.fleet = fleet
    this.resident = new Resident(this)
    this.settings = settings
    this.events = []
    this.session = emptyUsage()
  }
  log(text) {
    this.events = [...this.events.slice(-49), { at:Date.now(), text }]
  }
  disconnect() {
    this.resident.set(false)
    this.resident.unbind()
    this.pilot?.stop()
    this.c?.close()
    this.c = this.pilot = this.selected = null
    this.events = []
  }
  async connect(a,cookie) {
    this.available(a.id)
    this.reserved = a.id
    const c = new Game(a.base,cookie)
    try { await c.connect() }
    catch (e) { c.close(); throw e }
    finally { this.reserved = null }
    this.attach(a,c)
  }
  // A connected socket can already have a seat when moving an idle or paused
  // session to a newer client. Do not select another character or rejoin it.
  attach(a,c) {
    this.available(a.id)
    if (c.status!=='online' || c.base!==a.base || c.user.uid!==a.uid) throw Error('连接与已保存的账号不匹配')
    this.disconnect()
    this.c = c
    c.managed = userId=>this.fleet?.managed(c.base,this.settings.id,userId)
    this.resident.bind(c)
    this.selected = a.id
    this.settings.preferred = a.id
    this.settings.persist()
    c.on('notice', text => this.log(text))
    try {
      c.journal = new Journal(this.settings.dir,c,text=>this.log(text))
      if (c.room) c.journal.capture()
    }
    catch { this.log('本地复盘或百科暂不可用，请检查记录目录') }
    this.pilot = new Pilot(c,text => this.log(text),decide,this.session)
    this.log('已连接 · '+a.display)
  }
  available(id) {
    if (this.fleet?.occupied(id,this)) throw Error('这个游戏账号已在其他标签登录，请切换到对应标签')
  }
  status(ui = false) {
    const { c, pilot, settings:s } = this
    const r = c?.room, g = r?.game, p = c?.me
    const board = g && liveBoard(c)
    const status = {
      connection:c?.status || 'offline', selected:this.selected, player:c?.user?.displayName, resident:this.resident.status(),
      agent:{active:!!pilot?.active, paused:!!pilot?.paused, provider:s.config.provider, model:s.config.models[s.config.provider],
        calls:pilot?.calls || 0, deciding:!!pilot?.job, usage:pilot?.usage || emptyUsage(), session:this.session,
        afterMs:Math.max(0,(pilot?.postUntil || 0)-Date.now()),
        fallback:!!pilot?.active && pilot.cooldown > Date.now()},
      room:r && {
        code:r.code, rev:r.rev, config:r.config, private:r.private, host:r.hostId === c.user.id,
        owner:r.ownerId === c.user.id, seated:!!p, piece:p?.piece, paused:r.paused, pauseReason:r.pauseReason,
        turnUpkeep:g?.phase!=='over' && g?.turnUpkeep>0 ? g.turnUpkeep : undefined,
        rentBoostPct:r.config?.mode==='last' && g?.phase!=='over' && Number.isInteger(g?.rentBoostPct) && g.rentBoostPct>0 ? g.rentBoostPct : undefined,
        phase:g?.phase || 'lobby', round:g?.round, remainingMs:g && !r.paused ? Math.max(0,deadline(g)-c.now()) : null,
        turn:g && r.players[g.turn]?.name, winners:g?.winners?.map(id=>r.players.find(o=>o.id===id)?.name),
        players:r.players.map((o,i) => ({name:o.name,seat:i+1,pieceName:pieces[o.piece], mine:o === p, piece:o.piece, cash:o.cash, worth:g?.worth?.[o.id],
          online:o.online, out:o.out, auto:o.auto, bot:o.bot, current:g && r.players[g.turn]===o,
          estates:estates(board,g,o), items:o.items, pos:o.pos, die:o.die, talent:o.talent, spirit:o.spirit})),
        card:g?.card && [g.card.title,g.card.prompt,g.card.description], history:g?.log?.slice(-12),
        gestures:gestureMenu(c), canGesture:c.canGesture,
        canSticker:c.canSticker, chats:c.chats.slice(-15), trade:receivedTrade(c), trades:publicTrades(c), options:publicMenu(choices(c))
      },
      invites:c ? [...c.invites.values()].filter(m => m.until > Date.now()).map(({code,from,watch}) => ({code,from,watch})) : [],
      events:this.events.slice(-12)
    }
    if (ui) Object.assign(status, { config:s.config, accounts:s.accounts, saved:s.saved, ephemeral:!!s.secrets.temp, servers, pieces:roster(c), signatures, stickers:stickerLabels(p?.piece),
      records:pilot?.records.map(({context,...entry})=>entry) || [] })
    return status
  }
  async invoke(op, args = {}) {
    if (op === 'status') return this.status()
    if (op === 'view') return this.status(true)
    if (op === 'pieces') {
      const players=this.c?.room?.players || []
      return roster(this.c).map((name,piece)=>({piece,name,seat:players.findIndex(p=>p.piece===piece)+1 || null,
        preferred:this.settings.config.preferredPiece===piece}))
    }
    if (op === 'accounts') return this.settings.accounts
    if (op === 'journal') {
      if (!this.c?.journal) throw Error('请先连接游戏账号')
      return this.c.journal.info()
    }
    if (op === 'open_journal') {
      if (!this.c?.journal) throw Error('请先连接游戏账号')
      if (!this.fleet?.openJournal) throw Error('请手动打开复盘目录')
      await this.fleet.openJournal(this.c.journal.dir)
      return {ok:true}
    }
    if (op === 'resident') {
      if (args.enabled && this.busy) throw Error('请等待当前操作完成')
      this.resident.set(args.enabled)
      return this.status()
    }
    if (op === 'tune') {
      const previous = this.settings.config
      this.settings.tune(args)
      if (this.pilot?.active) {
        this.pilot.config = this.settings.config
        const {idleSeconds,adviceRate} = this.pilot.config
        if (previous.idleSeconds!==idleSeconds) this.pilot.resetIdle()
        if ((!idleSeconds || !adviceRate) && this.pilot.job?.idle) this.pilot.cancelRequest('主动建议或空闲观察已关闭')
      }
      if (this.resident.enabled && !this.c?.room) this.resident.next = Date.now()+this.settings.config.scanSeconds*1000
      return this.settings.config
    }
    if (op === 'usage') return {room:this.pilot?.usage || emptyUsage(),session:this.session}
    if (op === 'decision') {
      const record = this.pilot?.records.find(x=>args.id == null || x.id === args.id)
      if (!record) throw Error('暂无该条决策记录')
      return record
    }
    if (op === 'models') {
      const provider = args.provider || this.settings.config.provider
      const endpoint=normalizeEndpoint(provider,args.endpoint??this.settings.config.endpoints[provider])
      const protocol=normalizeProtocol(provider,args.protocol??this.settings.config.protocols[provider])
      const key=args.key || this.settings.modelKey(provider,endpoint,protocol)
      if (!key && !allowsNoKey(provider,endpoint)) throw Error('请先输入密钥')
      const ids=await listModels(provider,key,{endpoint,protocol})
      return {provider,ids}
    }
    if (op === 'stop' || op === 'pause_agent') {
      this.resident.set(false)
      this.pilot?.pause()
      return this.status()
    }
    if (this.busy) throw Error('操作进行中，请稍候')
    this.busy = true
    try { return await this.execute(op,args) }
    finally { this.busy = false }
  }
  async selectFreePiece(c,preferred) {
    const tried=new Set()
    if (preferred>=roster(c).length) this.log('当前版本没有这枚棋子，本局自动选择，保留首选设置')
    while (c.me && !c.room.game && c.me.piece<0 && tried.size<3) {
      const piece=freePiece(c,preferred,tried)
      if (piece<0) break
      tried.add(piece)
      try { await c.command({type:'select',code:c.room.code,piece}); return }
      catch { if (c.status!=='online') break }
    }
    if (c.me?.piece<0) this.log('自动选角未成功，请手动选择空闲棋子')
  }
  async execute(op,a) {
    const { c, settings:s, pilot } = this
    if (this.resident.enabled && ['configure','login','switch','disconnect','forget','create','resume','auto','test'].includes(op)) {
      throw Error('请先关闭常驻模式')
    }
    if (op==='join' && this.resident.enabled && !a.automatic) throw Error('手动加入前请先关闭常驻模式')
    if (['login','switch','disconnect','forget'].includes(op) && c?.room && c.status !== 'expired') throw Error('请先离开当前房间')
    switch (op) {
      case 'login': {
        const base=gameURL(a.server)
        if (typeof a.name!=='string'||!a.name.trim()||typeof a.password!=='string'||!a.password) throw Error('请填写账号和密码')
        const {user,cookie}=await login(base,a.name.trim(),a.password)
        let account
        try {
          const prior=s.accounts.find(x=>x.base===base && x.uid===user.uid)
          if (prior) this.available(prior.id)
          account=s.remember(base,user,cookie)
        } catch (error) {
          await logout(base,cookie).catch(()=>{})
          throw error
        }
        await this.connect(account,cookie)
        return this.status()
      }
      case 'switch':
        await this.connect(s.account(a.id),s.cookie(a.id))
        return this.status()
      case 'disconnect':
        this.disconnect()
        return this.status()
      case 'forget': {
        this.available(a.id)
        const account = s.account(a.id)
        if (this.selected === a.id) this.disconnect()
        let revoked = true
        try { await logout(account.base,s.cookie(a.id)) } catch { revoked = false }
        s.forget(a.id)
        return {revoked}
      }
      case 'configure':
        if (pilot?.active) throw Error('修改配置前请先暂停接管')
        s.configure(a)
        return { saved:s.saved, config:s.config }
      case 'test': {
        const { provider } = s.config
        if (provider === 'local') return {message:'本地策略无需密钥'}
        const key = s.modelKey(provider)
        if (!key && !allowsNoKey(provider,s.config.endpoints[provider])) throw Error('请先保存密钥')
        const start = Date.now()
        const record = {}
        await metered([this.session],record,()=>decide({...s.config,prompt:'只选 1'},key,'{"选项":[{"choice":1,"label":"掷骰"}]}',1,
          {chat:false,sticker:false}, AbortSignal.timeout(20000)))
        return {message:'测试成功 · '+(Date.now()-start)+' ms · '+(record.usage?.total ?? '未返回')+' tokens',usage:record.usage}
      }
    }
    if (!c || c.status !== 'online') throw Error('请先登录或选择已保存账号')
    const r = c.room
    if (op === 'hall' || op === 'saves') {
      const {rooms} = await c.command({type:op === 'hall' ? 'hall' : 'list'})
      return (rooms || []).filter(o => o.phase !== 'over' && (!o.private || o.member))
        .map(({ownerId,...room}) => room)
    }
    if (['create','join','resume'].includes(op)) {
      if (r) throw Error('请先离开当前房间')
      const cmd = {type:op}
      if (op === 'create') cmd.private = !!a.private
      else {
        Object.assign(cmd,parseRoom(a.code,c.base))
        const invite = c.invites.get(cmd.code)
        if (invite?.until > Date.now() && !cmd.inviteKey) cmd.nonce = invite.nonce
      }
      await c.command(cmd)
      if (c.me) await this.selectFreePiece(c,s.config.preferredPiece)
      if (!c.me) this.log('当前为观战席，不能接管对局')
      return this.status()
    }
    if (!r) throw Error('请先加入房间')
    if (a.code && a.code !== r.code) throw Error('当前房间已变化')
    const send = (type,rest={}) => c.command({type,code:r.code,rev:r.rev,...rest})
    switch (op) {
      case 'leave':
        if (!a.automatic) this.resident.set(false)
        pilot.stop()
        await send('leave')
        break
      case 'piece': {
        if (r.game) throw Error('请在准备房选棋子')
        const list=roster(c)
        if (!Number.isInteger(a.piece) || !list[a.piece]) throw Error('当前版本棋子序号为 0 到 '+(list.length-1))
        const bot=a.botSeat!==undefined
        const target=bot?r.players[a.botSeat-1]:c.me
        if (bot && (!Number.isInteger(a.botSeat) || r.hostId!==c.user.id || !target?.bot)) throw Error('只有房主能替人机选棋子')
        if (a.rev!==undefined && a.rev!==r.rev) throw Error('座位已变化，请重新选择')
        if (!target || r.players.some(p=>p!==target && p.piece===a.piece)) throw Error('棋子已被占用，请重新选择')
        await send('select',{piece:a.piece,...(bot && {playerId:target.id})})
        if (!bot) s.tune({preferredPiece:a.piece})
        break
      }
      case 'seat':
        await send('role',{watch:false})
        await this.selectFreePiece(c,s.config.preferredPiece)
        break
      case 'fill': case 'start': case 'pause': case 'continue':
        await send(op)
        break
      case 'rules': {
        if (!r.hostId || r.hostId!==c.user.id || r.game) throw Error('仅准备房的房主可以修改赛制')
        if (a.rev!==undefined && a.rev!==r.rev) throw Error('房间已变化，请重新打开对局设置')
        await send('config',{config:roomConfig(r.config,a)})
        break
      }
      case 'auto':
        pilot.start(s.config, s.modelKey(s.config.provider))
        break
      case 'act':
        if (pilot.active) throw Error('请先暂停 AI 接管')
        if (a.code !== r.code || !Number.isInteger(a.choice)) throw Error('操作需要房间号、最新 rev 和选项编号')
        await play(c,a.rev,choices(c)[a.choice-1])
        break
      case 'observe':
        if (!c.me) throw Error('尚未入座')
        return { code:r.code, rev:r.rev, data:JSON.parse(situation(c,choices(c),s.config.readChat)) }
      case 'say': await c.chat({text:a.text}); break
      case 'sticker': await c.chat({sticker:a.sticker}); break
      case 'emote':
        if (a.rev!==undefined && a.rev!==r.rev) throw Error('对局已更新，请重新选择动作')
        if (!gestureMenu(c).some(o=>o.item===a.item)) throw Error('当前棋子或服务器不支持这个动作')
        if (!c.canGesture) throw Error('请在等待他人行动且冷却结束时选择棋子动作')
        await send('emote',{item:a.item})
        break
      default: throw Error('未知操作')
    }
    return this.status()
  }
}
