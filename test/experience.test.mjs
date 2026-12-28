import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setImmediate as flush} from 'node:timers/promises'
import {Settings} from '../agent/settings.mjs'
import {Fleet} from '../agent/fleet.mjs'
import {Game} from '../agent/game.mjs'
import {Pilot,actionBudget} from '../agent/pilot.mjs'
import {defaults} from '../agent/model.mjs'
import {desktopMenu} from '../agent/controller.mjs'
import {ManualMenu} from '../agent/gui/manual.js'
import {choices} from '../agent/menu.mjs'
import catalog from '../game/catalog.json' with {type:'json'}

function session(t,n=1) {
  const path=mkdtempSync(join(tmpdir(),'friends-journey-'))
  const settings=new Settings(path)
  for(let i=1;i<n;i++) settings.addTab()
  const fleet=new Fleet(settings)
  const slots=[...fleet.slots.values()]
  const players=['山茶','橙子','果冻','老李'].map((name,i)=>({
    name,id:'private-player-'+i,piece:i,online:true,cash:1900,pos:1,items:[],turns:2
  }))
  const sent=[]
  slots.forEach((s,i)=>{
    const c=new Game('http://localhost/','')
    c.status='online'
    c.user={...players[i],uid:i+1}
    c.board={tiles:[{id:0,kind:'start',name:'起点'},{id:1,city:0,kind:'land',name:'空地',price:250,rents:[70,100,120]}],cities:[{name:'深圳'}],items:[]}
    c.release=catalog.release
    c.room={code:'ABC123',rev:1,players:structuredClone(players),hostId:players[3].id,
      config:{mode:'rounds',rounds:5,seconds:30},game:{round:2,phase:'buy',turn:3,deadline:Date.now()+30000,plots:{},quotes:{1:{price:250,proceeds:250}}}}
    c.command=async cmd=>sent.push({i,...cmd})
    s.settings.tune({chatRate:0,stickerRate:0,adviceRate:100,idleSeconds:1})
    s.attach({id:'test'+i,base:c.base,uid:i+1,display:c.user.name},c)
  })
  t.after(()=>{fleet.disconnect();rmSync(path,{recursive:true,force:true})})
  return {path,settings,slots,sent,fleet,...slots[0]}
}
function activate(s,config={}) {
  s.pilot.start({...s.settings.config,...config},'')
  clearTimeout(s.pilot.timer)
  s.pilot.timer=null
}
const remote={provider:'custom',models:{custom:'demo'},endpoints:{custom:'http://localhost/v1'}}
const turn=c=>{c.room.game.turn=0;c.room.rev++;c.emit('update')}

test('three seats share a single tip and a single call, even across simultaneous observations',async t=>{
  const {slots,sent}=session(t,3)
  let requests=0
  for(const slot of slots){
    slot.pilot.ask=async()=>{requests++;return {choice:0,text:'第4席，注意留现金。'}}
    activate(slot,remote)
    slot.pilot.nextScan=0
  }
  await Promise.all(slots.map(s=>s.pilot.tick()))
  assert.equal(requests,1)
  assert.equal(sent.length,1)
  assert.match(sent[0].text,/老李/)
  await slots[1].invoke('say',{text:'手动发言'})
  assert.equal(sent[1].text,'手动发言')
  assert.equal(slots[0].settings.config.chatRate,0)
  assert.equal(slots[0].settings.config.adviceRate,100)
})

test('a named seat keeps its reply and the same event on another host is independent',async t=>{
  const {slots,fleet}=session(t,3)
  for(const slot of slots){slot.settings.tune({chatRate:100});activate(slot)}
  const [a,b,c]=slots.map(s=>s.c)
  assert(!fleet.claim(a,'reply',97,{text:'橙子，轮到你了'}))
  assert(fleet.claim(b,'reply',97,{text:'橙子，轮到你了'}))
  assert(!fleet.claim(a,'reply',97,{text:'收到吗'}))
  assert(fleet.claim(a,'advice','some-decision'))
  assert(!fleet.claim(c,'advice','some-decision'))
  c.base='http://localhost:8111/'
  assert(fleet.claim(c,'advice','some-decision'))
  assert(fleet.roomTaken(a,'ABC123'))
  b.room=null
  assert(!fleet.roomTaken(a,'ABC123'))
  slots[1].resident.joining='ABC123'
  assert(fleet.roomTaken(a,'ABC123'))
})

test('background tab indicates an incoming message without exposing its text, or counting own messages',t=>{
  const {fleet,c}=session(t,2)
  const packet={type:'chat',code:c.room.code,text:'私房对局里的话'}
  c.receive({...packet,playerId:c.user.id})
  assert.equal(fleet.tabs()[0].lastChat,undefined)
  c.receive({...packet,playerId:c.room.players[1].id})
  const tabs=fleet.tabs()
  assert.equal(tabs[0].lastChat,2)
  assert.equal(tabs[1].lastChat,undefined)
  assert(!JSON.stringify(tabs).includes(packet.text))
  c.clearRoom()
  assert.equal(fleet.tabs()[0].lastChat,undefined)
})

test('a room mute silences pending speech, leaves the move valid and preserves the sliders on disk',async t=>{
  const {slots:[slot],c,pilot,sent,path}=session(t)
  slot.settings.tune({chatRate:100,stickerRate:80,adviceRate:43})
  const result=Promise.withResolvers()
  pilot.ask=()=>result.promise
  turn(c)
  activate(slot,remote)
  const task=pilot.tick()
  await slot.invoke('quiet',{enabled:true,code:c.room.code})
  result.resolve({choice:1,text:'过时的发言',sticker:'hello'})
  await task
  assert.deepEqual(sent.map(x=>x.action),['buy'])
  const {chatRate,stickerRate,adviceRate}=new Settings(path).config
  assert.deepEqual([chatRate,stickerRate,adviceRate],[100,80,43])
  assert(pilot.quiet)
  c.clearRoom()
  assert(!pilot.quiet)
  await assert.rejects(slot.invoke('quiet',{enabled:true,code:'ABC123'}),/房间/)
})

test('the deadline reserve increases with latency, waiting preferences persist and old profiles get a default',()=>{
  const c={now:()=>500}
  assert.equal(actionBudget(c,{},30000),6000)
  assert.equal(actionBudget(c,{decisionSeconds:22},30000),22000)
  assert.equal(actionBudget(c,{decisionSeconds:12},5000),3400)
  c.latency=1100
  assert.equal(actionBudget(c,{decisionSeconds:12},5000),1900)
  assert(actionBudget(c,{},1300)<0)
})

test('changing the wait limit on one tab never changes another tab',t=>{
  const {settings,slots,path}=session(t,2)
  assert.equal(settings.config.decisionSeconds,6)
  const config={provider:'local',prompt:'新风格',decisionSeconds:12}
  slots[1].settings.configure(config)
  const copy=new Settings(path)
  assert.equal(copy.config.decisionSeconds,6)
  assert.equal(copy.tabs.get(slots[1].settings.id).config.decisionSeconds,12)
  assert.throws(()=>slots[1].settings.configure({...config,decisionSeconds:999}),/等待/)
})

test('a burst of revisions coalesces to one current local action and pausing cancels the next wake',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:60000})
  const {c,pilot,sent,settings}=session(t)
  pilot.start(settings.config,'')
  for(let i=0;i<10;i++)turn(c)
  t.mock.timers.tick(40)
  assert(!sent.length)
  t.mock.timers.tick(10)
  await flush()
  assert.equal(sent.length,1)
  assert.equal(sent[0].rev,c.room.rev)
  turn(c)
  pilot.pause()
  t.mock.timers.tick(5000)
  await flush()
  assert.equal(sent.length,1)
})

test('a single mandatory action takes precedence without dropping the question',async t=>{
  const {slots:[slot],c,pilot,sent}=session(t)
  turn(c)
  c.room.game.phase='roll'
  activate(slot,{...remote,chatRate:100})
  pilot.ask=async()=>({choice:0,text:'收到啦'})
  c.receive({type:'chat',code:c.room.code,playerId:c.room.players[3].id,text:'在吗'})
  await pilot.tick()
  assert.equal(pilot.calls,0)
  assert.equal(sent[0].action,'roll')
  await pilot.tick()
  assert.equal(sent[1]?.text,'收到啦')
  assert.equal(pilot.calls,1)
})

test('switching to self during slow advice reclaims the turn, ignoring the cancelled answer',async t=>{
  const {slots:[slot],c,pilot,sent}=session(t)
  const result=Promise.withResolvers()
  activate(slot,remote)
  pilot.nextScan=0
  pilot.ask=(_config,_key,_state,n)=>n?{choice:1}:result.promise
  const task=pilot.tick()
  turn(c)
  result.resolve({choice:0,text:'上一回合的建议',usage:{input:10,output:4,total:14}})
  await task
  await pilot.tick()
  assert.deepEqual(sent.map(x=>x.action),['buy'])
  assert.equal(pilot.usage.total,14)
  assert.equal(pilot.usage.cancelled,1)
  assert.equal(pilot.usage.unknown,1)
  assert.equal(pilot.usage.pending,0)
})

test('only current manual labels can be committed, and attention stays local to a seated player',async t=>{
  const {slots:[slot],c,sent}=session(t)
  assert.equal(slot.attention(),'')
  turn(c)
  assert.equal(slot.attention(),'待操作')
  const choice=slot.status(true).room.options[0]
  await assert.rejects(slot.invoke('act',{...choice,rev:c.room.rev,code:c.room.code,label:'过时'}),/已变化/)
  assert.equal(sent.length,0)
  await slot.invoke('act',{...choice,rev:c.room.rev,code:c.room.code})
  assert.deepEqual(sent.map(x=>x.action),['buy'])
})

test('the two-step talent and die picker uses the original legal choice number',t=>{
  const {c}=session(t)
  const p=c.me
  p.talents=['rich','banker','architect','lucky']
  p.diceOffers=['steady','normal','adventure']
  const g=c.room.game
  g.phase='opening'
  g.opening={[p.id]:{rolls:[]}}
  const options=desktopMenu(choices(c),p)
  assert.equal(options.length,12)
  const picker=new ManualMenu(String,()=>{})
  const r={code:'ABC123',rev:3,options}
  assert.match(picker.render(r),/ABC123\/3\/1"/)
  picker.select({talent:'1'})
  const html=picker.render(r)
  assert.match(html,/银行家/)
  assert.match(html,/ABC123\/3\/4"/)
  assert.doesNotMatch(html,/ABC123\/3\/1"|private-player|nonce/)
  assert.match(picker.render({...r,rev:4}),/ABC123\/4\/4"/)
})

test('manual opening keeps all three selections while another seat confirms',async t=>{
  const {c,sent,slots:[slot]}=session(t)
  Object.assign(c.me,{talents:['rich','banker','architect','lucky'],diceOffers:['steady','normal','fast'],
    itemOffers:['reverse','gift','parcelPlus']})
  c.room.game.phase='opening'
  c.room.game.opening={[c.me.id]:{rolls:[]}}
  const picker=new ManualMenu(String,(_type,title,value)=>value+' '+title)
  const current=()=>slot.status(true).room
  const initial=picker.render(current())
  assert.equal((initial.match(/data-talent=/g)||[]).length,4)
  assert.equal((initial.match(/data-die=/g)||[]).length,3)
  assert.equal((initial.match(/data-starter=/g)||[]).length,3)
  assert.match(initial,/确认并掷双骰.*富二代.*稳健.*逆转未来/)
  for (const select of [{starter:'parcelPlus'},{die:'fast'},{talent:'1'}]) {
    picker.select(select)
    picker.render(current())
  }
  assert.deepEqual(sent,[])
  c.room.rev++
  const room=current(),html=picker.render(room)
  assert.match(html,/ABC123\/2\/18 确认并掷双骰.*银行家.*极速.*恶作剧快递 Plus/)
  assert.match(html,/45%/)
  assert.equal((html.match(/确认并掷双骰/g)||[]).length,1)
  await slot.invoke('act',{code:room.code,rev:room.rev,choice:18,label:room.options[17].label})
  assert.deepEqual(sent.map(({item,value,starterItem})=>[item,value,starterItem]),[['fast',1,'parcelPlus']])
  c.room.game.opening[c.me.id].rolls=[[3,4]]
  assert.equal(picker.render(current()),'')
})

test('risky offers need a separate confirmation which cannot survive a revision change',()=>{
  const picker=new ManualMenu(String,(type,title,value)=>type+'!'+title+'!'+value)
  const options=desktopMenu([{cmd:{action:'roll'},label:'掷骰'},{cmd:{action:'trade',nonce:'private'},label:'高风险报价',risk:true}])
  const room={code:'ABC123',rev:2,options}
  assert.match(picker.render(room),/data-risk="2"/)
  picker.select({risk:'2'})
  assert.match(picker.render(room),/确认执行!ABC123\/2\/2/)
  assert.doesNotMatch(picker.render({...room,rev:3}),/确认执行|private/)
})
