import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Game} from '../agent/game.mjs'
import {ViewStream,applyView} from '../agent/gui/frames.js'
import {Controller} from '../agent/controller.mjs'

function connected(t) {
  const game=new Game('http://127.0.0.1/','')
  const sent=[]
  const ws=game.ws={readyState:WebSocket.OPEN,send:data=>sent.push(JSON.parse(data)),close(){this.readyState=WebSocket.CLOSED}}
  game.user={id:'self'}
  game.status='online'
  game.room={code:'ABC123',rev:3,players:[{id:'self',piece:0,online:true},{id:'peer',piece:1,online:true}],game:{turn:1,phase:'roll'}}
  t.after(()=>game.close())
  return {game,ws,sent}
}

test('a delayed message receipt cannot hold a game command or be satisfied by a different chat',async t=>{
  const {game:c,sent}=connected(t)
  const controller=new Controller({})
  controller.c=c
  controller.status=()=>({})
  const delayed=controller.invoke('say',{code:c.room.code,text:'你好  桌友'})
  assert.equal(c.listenerCount('packet'),1)
  const turn=controller.invoke('pause',{})
  assert.deepEqual(sent.map(o=>o.type),['chat','pause','hall'])
  c.receive({type:'pong',nonce:String(Date.now())})
  c.receive({type:'chat',code:'ABC123',playerId:'peer',text:'你好 桌友'})
  c.receive({type:'chat',code:'ABC123',playerId:'self',text:'另一条'})
  c.receive({type:'chat',code:'ABC123',playerId:'self',sticker:'wow'})
  assert(c.pending && c.interaction)
  c.receive({type:'hall'})
  await turn
  assert(!c.pending && c.interaction)
  c.receive({type:'chat',code:'ABC123',playerId:'self',text:'你好 桌友'})
  await delayed
  assert.equal(c.listenerCount('packet'),0)
})

test('dropped cosmetic messages expire without disconnecting or accepting stale echoes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {game:c,ws}=connected(t)
  const missed=assert.rejects(c.chat({text:'没收到'}),/回执/)
  t.mock.timers.tick(2600)
  await missed
  assert.equal(ws.readyState,WebSocket.OPEN)
  assert.equal(c.status,'online')
  const other=c.chat({text:'新消息'})
  c.receive({type:'chat',code:c.room.code,playerId:'self',text:'没收到'})
  assert(c.interaction)
  c.receive({type:'chat',code:c.room.code,playerId:'self',text:'新消息'})
  await other
  assert.equal(c.listenerCount('packet'),0)
})

test('lost connection clears both queues, remembers the room and schedules one retry',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:3000})
  const {game:c}=connected(t)
  const move=assert.rejects(c.command({type:'act'}),/中断/)
  const message=assert.rejects(c.chat({text:'刚才'}),/中断/)
  c.lost(false)
  await Promise.all([move,message])
  assert.equal(c.listenerCount('packet'),0)
  assert.equal(c.status,'reconnecting')
  assert.equal(c.canSticker,false)
  assert.equal(c.room.code,'ABC123')
  assert.equal(c.retryAt,3700)
  let retries=0
  c.connect=async()=>{retries++;c.retryAt=0}
  c.retry()
  c.retry()
  t.mock.timers.tick(2000)
  assert.equal(retries,1)
  c.lost(true)
  c.retry()
  assert.equal(c.status,'expired')
  assert.equal(retries,1)
})

test('game timeout enters recovery before any stale command can be issued',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {game:c,sent}=connected(t)
  const move=assert.rejects(c.command({type:'act',code:'ABC123',rev:3,action:'roll'}),/同步/)
  t.mock.timers.tick(8500)
  await move
  assert.equal(c.status,'reconnecting')
  await assert.rejects(c.command({type:'act'}),/尚未连接/)
  assert.deepEqual(sent.map(x=>x.type),['act','hall'])
})

test('no gameplay command while restoring, and chat history stays within the original room',async t=>{
  const {game:c}=connected(t)
  c.receive({type:'chat',code:'ABC123',playerId:'peer',text:'旧房间'})
  c.restoring=true
  c.status='reconnecting'
  await assert.rejects(c.command({type:'act'}),/尚未连接/)
  const resuming=c.command({type:'resume',code:'ABC123'})
  c.receive({type:'state',now:Date.now(),room:{...c.room,rev:4}})
  c.receive({type:'hall'})
  await resuming
  c.receive({type:'state',now:Date.now(),room:{...c.room,code:'DEF456'}})
  assert.equal(c.chats.length,0)
  c.receive({type:'left',code:'ABC123'})
  assert.equal(c.room.code,'DEF456')
})

test('a reconnect acknowledgement without a fresh board retains the seat and retries safely',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:5000})
  const {game:c,sent}=connected(t)
  c.restoring=true
  c.status='reconnecting'
  const waiting=assert.rejects(c.command({type:'resume',code:c.room.code}),/最新局面/)
  c.receive({type:'hall'})
  await waiting
  assert.equal(c.room.code,'ABC123')
  assert.equal(c.status,'reconnecting')
  assert.equal(c.retryAt,5700)
  assert.equal(c.listenerCount('packet'),0)
  await assert.rejects(c.command({type:'act'}),/尚未连接/)
  assert.deepEqual(sent.map(x=>x.type),['resume','hall'])
})

test('a manual join follows an automatic list read exactly once, without running two mutations',async t=>{
  const {game:c,sent}=connected(t)
  const controller=new Controller({config:{preferredPiece:-1}})
  controller.c=c
  controller.status=()=>({})
  const room=c.room
  c.clearRoom()
  const hall=controller.invoke('hall')
  const join=controller.invoke('join',{code:room.code})
  const duplicate=assert.rejects(controller.invoke('join',{code:room.code}),/进行中/)
  assert.deepEqual(sent.map(x=>x.type),['hall'])
  c.receive({type:'hall',rooms:[]})
  await Promise.all([hall,duplicate])
  assert.deepEqual(sent.map(x=>x.type),['hall','join','hall'])
  c.receive({type:'state',room,now:Date.now()})
  c.receive({type:'hall'})
  await join
  assert(!controller.busy && !controller.listing)
})

test('a queued room request cannot run on a replacement connection',async t=>{
  const {game:c,sent}=connected(t)
  const controller=new Controller({})
  controller.c=c
  c.clearRoom()
  const saves=controller.invoke('saves')
  const resume=assert.rejects(controller.invoke('resume',{code:'XYZ123'}),/连接已变化/)
  const other=connected(t)
  controller.c=other.game
  c.receive({type:'list',rooms:[]})
  await Promise.all([saves,resume])
  assert.deepEqual(sent.map(x=>x.type),['list'])
  assert.equal(other.sent.length,0)
})

test('hall capacity includes private tables without disclosing them or breaking legacy responses',async t=>{
  const {game:c}=connected(t)
  const controller=new Controller({})
  controller.c=c
  c.clearRoom()
  const rooms=[{code:'PUBLIC',ownerId:'hidden',phase:'lobby'},{code:'SECRET',private:true,phase:'lobby'}]
  const visible=[{code:'PUBLIC',phase:'lobby'}]
  const read=async (args,extra)=>{
    const result=controller.invoke('hall',args)
    c.receive({type:'hall',rooms,...extra})
    return result
  }
  assert.deepEqual(await read({capacity:true},{count:4,limit:4}),{rooms:visible,capacity:{count:4,limit:4}})
  assert.deepEqual(await read({capacity:true},{}),{rooms:visible,capacity:null})
  assert.deepEqual(await read({capacity:true},{count:5,limit:4}),{rooms:visible,capacity:null})
  assert.deepEqual(await read({},{count:2,limit:4}),visible)
})

test('compact view patches rebuild the same room and reset on missing cursor, player, tab or room change',()=>{
  const stream=new ViewStream()
  const full={tab:'main',selected:'a',config:{prompt:'个人设定'},room:{code:'ABC123',rev:3,players:[{name:'甲'}],remainingMs:2300,trade:{a:1}}}
  const first=structuredClone(stream.send(full))
  full.room.rev++
  full.room.trade=undefined
  full.room.remainingMs=1200
  const data=structuredClone(stream.send(full,first.cursor))
  assert(data.mergeRoom)
  assert.deepEqual(Object.keys(data.patch),[])
  assert(!Object.hasOwn(data.room,'players'))
  assert.deepEqual(applyView(first,data),{...full,cursor:2})
  assert.throws(()=>applyView({...first,cursor:0},data),/同步/)
  assert(!stream.send(full,first.cursor).patch)
  const reset=stream.send({...full,room:{code:'DEF456'}},3)
  assert.equal(reset.mergeRoom,false)
  assert.deepEqual(applyView({...first,cursor:3},reset).room,{code:'DEF456'})
  const next=stream.send({...full,tab:'other'},reset.cursor)
  assert(!next.patch)
  const change=stream.send({...full,tab:'other',selected:'b'},next.cursor)
  assert(!change.patch)
  const left=stream.send({...full,tab:'other',selected:'b',room:null},change.cursor)
  assert(!applyView(change,left).room)
})

test('chat-only fetch is incremental and carries no model settings, credentials or other seat data',async t=>{
  const {game:c}=connected(t)
  const ctl=new Controller({})
  ctl.c=c
  ctl.selected='selected'
  for (let i=0;i<26;i++) c.receive({type:'chat',code:'ABC123',playerId:'peer',text:'消息'+i})
  const last=await ctl.invoke('chat_view',{after:25})
  assert.equal(last.chats.length,1)
  assert.equal(last.chats[0].seq,26)
  assert.equal(last.first,12)
  assert.deepEqual(Object.keys(last).sort(),['chats','code','first','rev','selected'])
})

test('chat bursts have a bounded tail and incremental reads never duplicate the last batch',async t=>{
  const {game:c}=connected(t)
  const ctl=new Controller({})
  ctl.c=c
  let messages=[]
  for (let batch=0;batch<30;batch++) {
    for(let i=0;i<20;i++) c.receive({type:'chat',code:'ABC123',playerId:'peer',text:String(20*batch+i+1)})
    const update=await ctl.invoke('chat_view',{after:messages.at(-1)?.seq})
    messages=messages.filter(x=>x.seq>=update.first).concat(update.chats)
    assert.equal(messages.length,15)
    assert.equal(new Set(messages.map(m=>m.seq)).size,15)
    assert.equal((await ctl.invoke('chat_view',{after:messages.at(-1).seq})).chats.length,0)
  }
  assert.equal(c.chats.length,40)
  assert.deepEqual(messages.map(m=>m.text),Array.from({length:15},(_,i)=>String(i+586)))
  c.clearRoom()
  assert.deepEqual((await ctl.invoke('chat_view')).chats,[])
})
