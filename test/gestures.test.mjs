import test from 'node:test'
import assert from 'node:assert/strict'
import {Game} from '../agent/game.mjs'
import {Controller} from '../agent/controller.mjs'
import {gestureMenu,gestureLabel,signatures,pieces} from '../agent/roster.mjs'
import catalog from '../game/catalog.json' with {type:'json'}

function seated() {
  const c=new Game('http://127.0.0.1/','')
  const players=[12,22,23].map((piece,i)=>({id:'seat-'+i,name:pieces[piece],piece,online:true}))
  c.room={code:'POSE81',rev:19,players,spectators:[{id:'viewer'}],game:{phase:'roll',turn:1}}
  c.status='online'
  c.user={id:players[0].id}
  c.release=catalog.release
  return c
}

test('all signatures follow the seating order and only supported servers are offered the fourth button',()=>{
  const c=seated()
  for (let i=0;i<pieces.length;i++) {
    c.me.piece=i
    assert.deepEqual(gestureMenu(c).at(-1),{item:'signature',label:signatures[i]})
    assert.equal(gestureLabel(i,'signature'),signatures[i])
  }
  c.release={version:catalog.release.version}
  assert.equal(gestureMenu(c).length,4)
  for (const release of [{iteration:80},{version:catalog.updates.find(row=>row.id==='#0080').version},{version:'unknown'},null]) {
    c.release=release
    assert.deepEqual(gestureMenu(c).map(o=>o.item),['jump','spin','sway'])
  }
  c.room.game=null
  assert.deepEqual(gestureMenu(c),[])
})

test('spectators, inactive players and non-interactive phases cannot send gestures',()=>{
  const c=seated()
  assert(c.canGesture)
  for (const phase of ['lobby','opening','order','over','auction','ballot']) {
    c.room.game.phase=phase
    assert.equal(c.canGesture,false,phase)
  }
  for (const prepare of [
    c=>c.status='reconnecting', c=>c.me.out=true, c=>c.me.auto=true, c=>c.me.bot=true,
    c=>c.me.online=false, c=>c.room.paused=true, c=>c.room.game.turn=0,
    c=>c.room.game.endsAt=c.now()-10, c=>c.room.game=null, c=>c.me.piece=-1,
    c=>c.user.id='viewer', c=>c.pending=()=>{}, c=>c.me.piece=pieces.length
  ]) {
    const fresh=seated()
    prepare(fresh)
    assert.equal(fresh.canGesture,false,String(prepare))
  }
})

test('a gesture is tied to a live room and has no chosen target, other piece or action',async()=>{
  const ctr=new Controller({})
  const c=ctr.c=seated()
  const sent=[]
  c.command=async value=>sent.push(value)
  ctr.status=()=>({})
  const emote=args=>ctr.invoke('emote',{item:'signature',...args})
  await assert.rejects(emote({rev:12}),/更新/)
  await assert.rejects(emote({code:'POSE80'}),/房间/)
  await assert.rejects(emote({item:'roll'}),/不支持/)
  c.release={iteration:80}
  await assert.rejects(emote({}),/不支持/)
  c.release=catalog.release
  c.room.paused=true
  await assert.rejects(emote({}),/等待/)
  c.room.paused=false
  const before=structuredClone(c.room)
  await emote({rev:19,code:c.room.code,playerId:'seat-1',piece:15})
  assert.deepEqual(c.room,before)
  assert.deepEqual(sent,[{type:'emote',code:'POSE81',rev:19,item:'signature'}])
})

test('shared emote acknowledgements, chat labels and cooldown do not alter sticker timing or turn state',t=>{
  t.mock.timers.enable({apis:['Date'],now:2000})
  const c=seated()
  const before=structuredClone(c.room)
  const packet={type:'emote',playerId:'seat-1',item:'signature'}
  for (const bad of [{item:'__proto__'},{item:['spin']},{code:'OTHER1'},{playerId:'viewer'},{playerId:'none'}]) c.receive({...packet,...bad})
  assert.deepEqual(c.chats,[])
  c.receive({...packet,piece:15,sticker:'wow'})
  assert.equal(c.chats[0].text,'战术致意')
  assert.equal(c.chats[0].piece,22)
  assert.equal(c.chats[0].sticker,undefined)
  assert(c.canGesture)
  c.receive({...packet,playerId:'seat-2'})
  assert.equal(c.chats[1].text,'伞下守护')
  c.receive({...packet,playerId:c.user.id})
  assert(c.chats[2].mine)
  assert.equal(c.chats[2].text,'玫瑰谢礼')
  assert(c.canSticker)
  t.mock.timers.tick(699)
  assert.equal(c.canGesture,false)
  t.mock.timers.tick(1)
  assert(c.canGesture)
  assert.deepEqual(c.room,before)
  c.clearRoom()
  assert.equal(c.canGesture,false)
  assert.deepEqual(c.chats,[])
})
