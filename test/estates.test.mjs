import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, mkdtempSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Game} from '../agent/game.mjs'
import {Fleet} from '../agent/fleet.mjs'
import {Settings} from '../agent/settings.mjs'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'friends-estates-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const fleet=new Fleet(new Settings(dir)), slot=fleet.slots.get('main')
  const c=slot.c=new Game('http://127.0.0.1/','')
  c.user={id:'viewer'}
  c.status='online'
  const players=[{name:'甲',id:'owner-a',online:true,piece:0,bonds:[1],bond:0},{name:'乙',id:'owner-b',online:true,piece:1}]
  const tiles=['福田','新宿','梅田','中之岛','难波'].map((name,i)=>({name,city:[0,2,1,1,1][i],kind:'land'}))
  c.board={tiles,cities:['深圳','大阪','东京'].map(name=>({name})),items:[]}
  const plots=Object.fromEntries(tiles.map((_,i)=>[i,{owner:'owner-a',level:i%3}]))
  const game={turn:0,phase:'roll',round:32,turnUpkeep:570,rentBoostPct:30,plots}
  c.room={code:'SAMPLE',config:{mode:'last',seconds:30},players,game,rev:3}
  return {c,game,players,fleet,room:()=>slot.status().room}
}

test('visible city holdings follow ownership, authoritative bonds and server upkeep',t=>{
  const {c,game,players,room}=fixture(t)
  const first=room()
  assert.equal(first.seated,false)
  assert.equal(first.turnUpkeep,570)
  assert.equal(first.rentBoostPct,30)
  assert.deepEqual(first.players[0].estates,[
    {city:'深圳',bond:false,plots:[{name:'福田',level:1}]},
    {city:'大阪',bond:true,plots:[{name:'梅田',level:3},{name:'中之岛',level:1},{name:'难波',level:2}]},
    {city:'东京',bond:false,plots:[{name:'新宿',level:2}]}
  ])
  assert.deepEqual(first.players[1].estates,[])
  c.user=players[1]
  c.room.paused=true
  game.turnUpkeep=100
  game.rentBoostPct=5
  game.plots[4].owner=players[1].id
  players[0].bonds=[]
  players[0].bond=1
  assert.equal(room().turnUpkeep,100)
  assert.equal(room().rentBoostPct,5)
  assert.equal(room().players[0].estates[1].bond,false)
  assert.equal(room().players[1].estates[0].plots[0].name,'难波')
  delete players[0].bonds
  assert.equal(room().players[0].estates[1].bond,true)
  players[0].out=true
  assert.equal(room().players[0].estates[1].bond,false)
  game.phase='over'
  assert.equal(room().turnUpkeep,undefined)
  assert.equal(room().rentBoostPct,undefined)
  c.room.game=null
  assert.equal(room().turnUpkeep,undefined)
  assert.equal(room().rentBoostPct,undefined)
  assert.deepEqual(room().players[0].estates,[])
})

test('the room header uses the server rent increase only in elimination games',t=>{
  const {c,game,room}=fixture(t)
  for (const mode of ['time','rounds']) {
    c.room.config.mode=mode
    assert.equal(room().rentBoostPct,undefined)
  }
  c.room.config.mode='last'
  for (const value of [0,-5,'30',undefined]) {
    game.rentBoostPct=value
    assert.equal(room().rentBoostPct,undefined)
    assert.equal(room().turnUpkeep,570)
  }
})

async function viewFixture(t,fleet,key) {
  const fields={}, events={}, calls=[]
  const html=readFileSync(new URL('../agent/gui/index.html',import.meta.url),'utf8')
  for(const [,id] of html.matchAll(/ id="([^"]+)"/g)) fields[id]={
    dataset:{},style:{setProperty(){}},classList:{toggle(){}},addEventListener(){},
    setAttribute(){},checkValidity:()=>true,querySelector:()=>({}),querySelectorAll:()=>[],replaceChildren(){},parentElement:{classList:{toggle(){}}}
  }
  globalThis.document={images:[],getElementById:id=>fields[id],querySelector:()=>({}),
    addEventListener:(event,handler)=>{events[event]=handler}}
  globalThis.window={friends:{invoke:async(op,args)=>{
    calls.push(op)
    return structuredClone({...await fleet.invoke(op,args),update:{stage:'idle'}})
  }}}
  t.after(()=>{delete globalThis.document;delete globalThis.window})
  t.mock.timers.enable({apis:['setTimeout']})
  await import('../agent/gui/app.js?view='+key)
  assert.equal(fields.fatal.textContent,undefined)
  const next=async()=>{t.mock.timers.tick(800);await new Promise(resolve=>setImmediate(resolve))}
  return {fields,events,calls,next}
}

test('viewing grouped estates is local, keeps the panel open across updates and clears for another room',async t=>{
  const {c,game,players,fleet}=fixture(t)
  const {fields,events,calls,next}=await viewFixture(t,fleet,'estates')
  assert.equal(fields.upkeep.textContent,'生活费 −570')
  assert.equal(fields.rentBoost.hidden,false)
  assert.equal(fields.rentBoost.textContent,'租金 +30%')
  assert.match(fields.players.innerHTML,/地产 5 块/)
  assert.match(fields.players.innerHTML,/暂无地产/)
  const open=()=>events.click({target:{closest:()=>({dataset:{estateSeat:'1'}})}})
  open()
  assert.equal(fields.estates.hidden,false)
  assert.match(fields.estates.innerHTML,/深圳.*还差 2 块.*大阪.*羁绊生效.*东京/)
  assert.match(fields.estates.innerHTML,/中之岛.*1 级/)
  c.room.rev++
  players[0].bonds=[]
  delete game.plots[4]
  delete game.turnUpkeep
  delete game.rentBoostPct
  await next()
  assert.equal(fields.upkeep.hidden,true)
  assert.equal(fields.rentBoost.hidden,true)
  assert.equal(fields.rentBoost.textContent,'')
  assert.equal(fields.estates.hidden,false)
  assert.match(fields.estates.innerHTML,/大阪.*还差 1 块/)
  assert.doesNotMatch(fields.estates.innerHTML,/难波/)
  open()
  assert.equal(fields.estates.hidden,true)
  open()
  c.room.code='SECOND'
  await next()
  assert.equal(fields.estates.hidden,true)
  assert.deepEqual([...new Set(calls)],['view'])
})

test('shared settlement renders only the viewer’s offers, clears confirmed actions and shows the anonymous receipt',async t=>{
  const {c,game,players,fleet}=fixture(t)
  const slot=fleet.slots.get('main')
  slot.selected='temporary'
  const [p,q]=players
  c.user=p
  p.pos=0
  p.cash=470
  Object.assign(game,{phase:'settle',turn:1,businessRules:true,liquidation:[{tile:2,book:200,proceeds:100}],
    finale:{start:31,pending:[p.id,q.id],canDecline:true}})
  const {fields,calls,next}=await viewFixture(t,fleet,'bill')
  assert.equal(fields.upkeep.textContent,'轮末生活费 −570')
  assert.match(fields.stage.innerHTML,/全桌.*决胜结算.*请选择变卖的地产/)
  assert.match(fields.manual.innerHTML,/变卖梅田.*交费余 0/)
  assert.match(fields.manual.innerHTML,/data-risk="2".*放弃变卖/)
  c.room.rev++
  game.finale.pending=[q.id]
  delete game.liquidation
  await next()
  assert.match(fields.stage.innerHTML,/等待全桌确认/)
  assert.equal(fields.manual.innerHTML,'')
  c.room.rev++
  game.phase='over'
  game.finale.bill={round:32,fee:570,byMerit:true,basis:'同分双骰',rows:players.map((x,i)=>({
    id:x.id,net:525,cash:300,paid:300,rent:88,rolls:[[5-i,6]]}))}
  game.winners=[p.id]
  await next()
  assert.match(fields.stage.innerHTML,/同分双骰.*扣费前净资产 525/)
  fields.reviewSelect={}
  fields.reviewDetail={}
  fields.journal.open=true
  c.journal={info:()=>({entries:141,updates:[],history:[{code:c.room.code,mode:'last',won:true,rounds:32,
    closing:{判胜依据:'同分双骰',本轮生活费:570,轮末账单:[
      {席位:1,扣费前现金:300,扣费前净资产:525,实收租金:88,实付:300,双骰:[[5,6]]}]}}]})}
  await fields.journal.ontoggle()
  assert.match(fields.reviewDetail.innerHTML,/决胜账单.*同分双骰.*第 1 席.*525.*88.*5 \+ 6/)
  assert.doesNotMatch(fields.reviewDetail.innerHTML,/owner-/)
  assert.deepEqual([...new Set(calls)],['view','journal'])
})
