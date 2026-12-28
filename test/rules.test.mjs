import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {compactState} from '../agent/context.mjs'
import {Game} from '../agent/game.mjs'
import {quizView} from '../agent/quiz.mjs'
import {Controller} from '../agent/controller.mjs'
import {eventReply, tableEvents} from '../agent/events.mjs'
import {choices, publicMenu, publicTrades, receivedTrade, situation} from '../agent/choices.mjs'
import {buyoutsLeft, tradesLeft, rentInfo, tax, preview} from '../agent/headless.mjs'
import {handbook, Journal, MEMORY_BYTES} from '../agent/journal.mjs'
import {observeWait,quickHint,localHint} from '../agent/observation.mjs'
import {stickerLabels, pieces, roster, freePiece} from '../agent/roster.mjs'
import {localChoice, play, Pilot} from '../agent/pilot.mjs'
import {Resident, candidates, hostRequest} from '../agent/resident.mjs'
import {defaults} from '../agent/model.mjs'
import catalog from '../game/catalog.json' with {type:'json'}

// Synthetic table. No network connections, API credentials or saved accounts.
function table(phase='roll',turn=0) {
  const c=new Game('http://127.0.0.1/','')
  const players=['甲同学','乙同学','丙同学'].map((name,i)=>({
    id:'wire-id-'+i, name, piece:i, pos:i+1, online:true, cash:2000, items:[], turns:5
  }))
  const [p,q,u]=players
  c.status='online'
  c.user={id:p.id,uid:'offline-seat'}
  c.release=catalog.release
  c.time=1000
  c.now=()=>c.time
  const tiles=Array.from({length:56},(_,id)=>({id,city:0,name:'测试格'+id,kind:'item'}))
  for (const row of catalog.book.filter(e=>e.kind==='land')) {
    const {id,city,title,price,upgrade,rents}=row
    tiles[id]={id,city,name:title,price,upgrade,rents,kind:'land'}
  }
  tiles[3].kind='fork'
  tiles[40].kind='challenge'
  tiles[41].kind='chance'
  tiles[42].kind='bonus'
  const items=catalog.book.filter(e=>e.kind==='item').map(({id,title,price,target,summary})=>({
    id,name:title,price,target,desc:summary
  }))
  c.board={tiles,items,cities:[0,1,2,3].map(i=>({name:'城市'+i}))}
  const quotes=Object.fromEntries(tiles.filter(t=>t.price).map(t=>[t.id,{price:t.price,proceeds:t.price}]))
  const g={phase,turn,round:6,plots:{},quotes,deadline:30000,log:[],worth:Object.fromEntries(players.map(o=>[o.id,o.cash]))}
  c.room={code:'ABC123',rev:5,hostId:q.id,players,config:{mode:'rounds',rounds:60,seconds:30},game:g}
  c.sent=[]
  c.command=async cmd=>{ c.sent.push(cmd) }
  return {c,p,q,u,g}
}

test('bundled public catalogue is data only, with unique keys and public announcements',()=>{
  assert.deepEqual(readdirSync(new URL('../game/',import.meta.url)), ['catalog.json'])
  assert.deepEqual(catalog.release,{edition:'#0102',iteration:102,version:'V20261228_02_PUBLISH'})
  assert.equal(handbook().size,141)
  assert.equal(catalog.book.length,handbook().size)
  assert.equal(catalog.updates[0].id,catalog.release.edition)
  assert.equal(catalog.book.filter(e=>e.kind==='item').length,37)
  const card=handbook().get('item:reverse')
  assert.deepEqual([card.title,card.grade,card.price],['逆转未来','圣遗物',300])
  assert.match(card.summary,/翻倍骰或遥控骰子/)
  const gift=handbook().get('item:gift')
  assert.equal(gift.price,150)
  assert.match(gift.summary,/87%.*1～500.*12%.*1～300.*1% 空袋/)
  assert(gift.details.some(d=>/原价 150.*净赚约 30.*45%/.test(d.text)))
  assert(catalog.rules.some(r=>r.title==='福袋' && r.summary.includes('出局')))
  assert(catalog.rules.some(r=>r.title==='阶梯涨租' && /16 轮.*5%.*26 轮.*30%.*340/.test(r.summary)))
  assert(catalog.tips.some(t=>/生活费旁.*租金涨幅/.test(t.summary)))
  assert(handbook().get('item:doubleRent').details.some(d=>/无法再提高.*不可选/.test(d.text)))
  assert.equal(catalog.rules.length,86)
  assert.equal(catalog.tips.length,77)
  assert(catalog.rules.some(r=>r.title==='开局比点' && /37 种.*互不重复.*神偷.*25 秒/.test(r.summary)))
  assert(catalog.book.filter(e=>e.kind==='item').every(e=>e.details.some(d=>d.label==='开局道具' && d.text.includes('等概率'))))
  assert(catalog.rules.some(r=>r.title==='四城羁绊奖励' && /深圳.*全图.*八折.*六折.*强购.*拍卖.*自由交易/.test(r.summary)))
  assert(catalog.tips.some(t=>/深圳羁绊/.test(t.title) && /梅田.*240.*192.*160.*96/.test(t.detail)))
  assert(handbook().get('item:permit').details.some(d=>/深圳羁绊.*全图.*六折/.test(d.text)))
  assert(handbook().get('land:1').details.some(d=>/全图.*六折.*八折/.test(d.text)))
  assert.equal(catalog.updates.length,99)
  const updates=new Map(catalog.updates.map(u=>[u.id,u]))
  assert.equal(updates.size,catalog.updates.length)
  assert.ok(catalog.updates.every((u,i,all)=>/^#\d{4}$/.test(u.id) && (!i || u.id<all[i-1].id)))
  assert.deepEqual(['#0100','#0099','#0098','#0097','#0096','#0095','#0094','#0093'].map(id=>updates.get(id).important),
    [true,false,false,false,false,true,true,false])
  assert.equal(updates.get('#0102').important,true)
  assert.match(updates.get('#0102').title,/开局道具三选一.*37/)
  assert.match(updates.get('#0101').title,/道具.*音效/)
  assert.match(updates.get('#0100').title,/终局决胜.*租金.*快递.*出局/)
  assert(catalog.rules.some(r=>r.title==='收手或继续' && /租金.*快递.*立即出局.*实际支付/.test(r.summary)))
  assert(catalog.rules.some(r=>r.title==='全员不足' && /净资产.*实收租金.*现金.*双骰/.test(r.summary) && !r.summary.includes('欠款')))
  assert(catalog.tips.some(t=>/只有生活费.*轮末.*立即出局/.test(t.summary) && /500.*留场/.test(t.detail)))
  for (const id of ['item:gift','item:parcel','item:parcelPlus','land:1']) {
    assert(handbook().get(id).details.some(d=>d.text.includes('立即出局')),id)
  }
  assert.match(updates.get('#0099').title,/继续对局/)
  assert.match(updates.get('#0098').title,/37 种道具.*光影/)
  assert.match(updates.get('#0097').title,/12 桌.*15 分钟/)
  assert.match(updates.get('#0096').title,/剩余步数/)
  assert(catalog.rules.some(r=>r.title==='名牌与对局动态' && /黄色标签.*剩余步数/.test(r.summary)))
  assert(handbook().get('item:magnet').details.some(d=>/多人同格时，点各自的名字/.test(d.text)))
  assert.match(updates.get('#0095').title,/终局决胜/)
  assert(catalog.rules.some(r=>r.title==='轮末交费' && /锁定变卖选择.*15 秒/.test(r.summary)))
  assert(catalog.tips.some(t=>t.title==='决胜时可以收手' && /实收租金/.test(t.detail)))
  assert.match(updates.get('#0094').title,/240 道次元问答/)
  assert(catalog.rules.some(r=>r.title==='次元题库' && /240.*四个选项/.test(r.summary)))
  assert(catalog.tips.some(t=>t.title==='机遇答错也能领钱'))
  const quiz=catalog.book.filter(row=>row.quizRewards)
  assert.equal(quiz.length,8)
  for(const c of quiz){
    assert.deepEqual(c.quizRewards,c.kind==='chance'?[60,100,160]:[180,280,400])
    assert.ok(c.details.some(d=>/入门.*进阶.*硬核/.test(d.text)))
    assert.equal(c.prompt,undefined)
    assert.equal(c.answer,undefined)
  }
  assert.equal(catalog.signatures[0],'分你一颗糖')
  assert(catalog.rules.some(r=>r.title==='交易次数' && r.summary.includes('再报价')))
  assert.match(updates.get('#0093').title,/本局收支.*金币走势/)
  assert(updates.get('#0093').changes.some(s=>/37 种道具.*浮雕/.test(s)))
  assert(catalog.rules.some(r=>r.title==='本局收支' && /人机.*头像.*菱形.*300 金币.*仅本人可见.*旧存档/.test(r.summary)))
  assert(catalog.tips.some(t=>t.title==='看名牌，认房主' && /浅色.*金色/.test(t.summary)))
  assert(catalog.tips.some(t=>t.title==='钱花到哪里了' && /头像.*菱形/.test(t.summary) && /300 金币.*收支明细/.test(t.detail)))
  assert.match(updates.get('#0092').title,/像素棋子.*光影/)
  assert(catalog.rules.some(r=>r.title==='从登录页点「看棋盘」' && /像素棋子.*路灯.*极简模式/.test(r.summary)))
  assert(catalog.tips.some(t=>t.title==='日落以后看夜景' && /环岛漫游.*路灯/.test(t.detail)))
  assert.match(updates.get('#0091').title,/深圳羁绊.*全图/)
  assert.match(updates.get('#0090').title,/破产淘汰.*阶梯涨租/)
  assert.match(updates.get('#0089').title,/福袋.*扣钱.*空袋/)
  assert.match(updates.get('#0088').title,/HD-2D/)
  assert.match(updates.get('#0087').title,/棋子图鉴/)
  assert.match(updates.get('#0086').title,/全部道具.*交易.*福袋/)
  assert.match(updates.get('#0085').title,/主动撤回/)
  assert(catalog.rules.some(r=>r.summary.includes('第 32 轮扣 570')))
  assert(catalog.rules.some(r=>r.summary.includes('地产按城市分组')))
  assert.equal(catalog.signatures.length,32)
  assert.equal(catalog.signatures[12],'玫瑰谢礼')
  assert(catalog.rules.some(r=>r.title==='等待时的互动' && r.summary.includes('招牌动作')))
  assert.doesNotMatch(JSON.stringify([catalog.rules,catalog.tips,catalog.book]),/手牌税|道具税|囤牌税|超出 4 张/)
  assert(catalog.rules.some(r=>r.title==='交易定价' && r.summary.includes('130%')))
  assert(catalog.rules.some(r=>r.title==='价格风险' && r.summary.includes('20%')))
  assert.ok(catalog.updates.every(e=>e.title && e.changes?.length))
  assert.doesNotMatch(JSON.stringify(catalog),/=>|(?:import|export)\s+|<script|\bfunction\s|https?:\/\/|\.m?js\b/i)
  assert.ok(handbook().get('item:deed').details.some(d=>d.text.includes('最初发起人')))
  assert.equal(pieces.length,32)
  assert.equal(stickerLabels(22).hello,'敬礼')
  assert.equal(stickerLabels(0).hello,'问候')
  assert.equal(freePiece(table().c,29),29)
})

test('quiz payouts use the live difficulty and shuffled choices, including reconnect and result',async()=>{
  for(const kind of ['challenge','chance']) for(const level of [1,2,3]){
    const chance=kind==='chance'
    const {c,p,g}=table(chance?'chanceChoice':'challenge')
    const schedule=chance?[60,100,160]:[180,280,400]
    const reward=chance?150:schedule[level-1]+100
    const card=g.card={kind,playerId:p.id,id:chance?'passport':'metro',title:'测试问答',
      prompt:'这是一道测试题',quiz:{topic:'模拟题材',difficulty:level},quizRewards:schedule,
      reward,bonus:chance?0:100,penalty:chance?0:90,choices:['南','北','西','东'].map((label,i)=>({label,value:i+1}))}
    const ctl=new Controller({config:defaults})
    ctl.c=c
    const menu=choices(c)
    assert.deepEqual(menu.slice(0,4).map(o=>o.label),['A · 南','B · 北','C · 西','D · 东'])
    assert.equal(menu[4].label,chance?'只领保底 +150':'放弃挑战 −90')
    assert.equal(localChoice(menu).cmd.action,'choose')
    const context=compactState(situation(c,menu),menu.length,{},{}).data
    assert.equal(context.卡片.难度,['入门','进阶','硬核'][level-1])
    assert.equal(context.卡片.题目,card.prompt)
    assert.equal(context.卡片.题材,card.quiz.topic)
    assert.equal(ctl.status().room.quiz.stakes,context.卡片.奖惩)
    if(chance) assert.ok(context.卡片.奖惩.includes('保底 +150，答对另加 '+schedule[level-1]))
    else assert.ok(context.卡片.奖惩.includes('答对 +'+reward+'（含追赶 +100）'))
    assert.deepEqual(context.选项,publicMenu(menu))
    assert.doesNotMatch(JSON.stringify(context),/wire-id-|quizSeen|variant|正确答案/)
    c.room.rev++
    await assert.rejects(()=>play(c,c.room.rev-1,menu[2]),/局面已变化/)
    assert.equal(c.sent.length,0)
    await play(c,c.room.rev,choices(c)[2])
    assert.deepEqual(c.sent,[{type:'act',code:c.room.code,rev:c.room.rev,action:'choose',value:3}])
    g.phase='result'
    Object.assign(card,{outcome:'答案是西，已结算',choices:[],reward:chance?150+schedule[level-1]:reward})
    assert.equal(ctl.status().room.quiz.stakes,card.outcome)
    assert.deepEqual(choices(c).map(e=>e.cmd.action),['ack'])
  }
})

test('quiz observation is read-only and legacy cards keep the old rules',t=>{
  const {c,p,q,g}=table('chanceChoice',1)
  const dir=mkdtempSync(join(tmpdir(),'friends-quiz-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  c.journal=new Journal(dir,c,()=>{})
  const card=g.card={kind:'chance',playerId:q.id,id:'passport',title:'城市护照',quiz:{difficulty:2,topic:'测试题材'},
    prompt:'自定义测试题',reward:100,quizRewards:[60,100,160],choices:[1,2,3,4].map(value=>({value,label:'测试'+value}))}
  assert.deepEqual(choices(c),[])
  const report=observeWait(c,Date.now()-3500)
  assert.ok(report.当前选项.includes('只领保底 +100'))
  const view=compactState(situation(c,[],false,null,report),0,{task:'idle'},{}).data
  assert.equal(view.卡片.题目,card.prompt)
  assert.equal(view.选项,undefined)
  g.turn=0
  card.playerId=p.id
  for(const held of [c.room,p]) {
    const key=held===p?'auto':'paused'
    held[key]=true
    assert.deepEqual(choices(c),[])
    held[key]=false
  }
  delete card.quiz
  delete card.quizRewards
  Object.assign(card,{id:'vault',title:'旧谜题',description:'猜一个汉字',kind:'challenge'})
  g.phase='challenge'
  c.release={iteration:93}
  assert.equal(quizView(card),undefined)
  assert.equal(choices(c).at(-1).label,'放弃本次操作')
  assert.equal(c.journal.context().百科.相关规则[0],'旧谜题 · 猜一个汉字')
  assert.ok(Array.isArray(JSON.parse(situation(c,choices(c))).卡片))
  assert.deepEqual(c.sent,[])
})

test('the table ledger announcement follows the server edition without requesting any account history',t=>{
  const {c}=table()
  const dir=mkdtempSync(join(tmpdir(),'friends-edition-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=new Journal(dir,c,()=>{})
  const current=catalog.updates.find(u=>u.id==='#0093')
  const prior=catalog.updates.find(u=>u.id==='#0092')
  for (const entry of [prior,current]) {
    c.release={version:entry.version}
    assert.equal(journal.context().百科.最新公告,entry.title)
  }
  assert.deepEqual(c.sent,[])
})

test('reverse status follows the active seat through compact decisions, hints and replay',t=>{
  const {c,p,q,g}=table()
  const dir=mkdtempSync(join(tmpdir(),'friends-direction-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=c.journal=new Journal(dir,c,()=>{})
  p.reverseArmed=true
  p.remoteDice=2
  c.emit('update')
  const decision=()=>{
    const menu=choices(c)
    return compactState(situation(c,menu),menu.length,{},{}).data
  }
  assert.deepEqual(decision().逆转未来,{状态:'下次掷骰反向',遥控点数:2})
  assert.match(decision().百科.相关规则[0],/逆转未来/)
  delete p.reverseArmed
  delete p.remoteDice
  Object.assign(g,{phase:'path',reverse:true,steps:2})
  p.pos=4
  c.room.rev++
  c.emit('update')
  assert.deepEqual(decision().逆转未来,{状态:'反向移动',剩余步数:2})
  assert.match(decision().百科.相关规则[0],/剩 2 步才抽卡/)
  const observer={status:c.status,room:c.room,user:q,me:q,release:c.release,board:c.board,now:c.now}
  const report=observeWait(observer,Date.now())
  assert.deepEqual(report.逆转未来,decision().逆转未来)
  assert.match(localHint(report),/奖励格.*抽卡格/)
  g.blocks={42:{owner:q.id}}
  assert.match(localHint(observeWait(observer,Date.now())),/路障/)
  delete g.blocks
  const idle=compactState(situation(observer,[],false,null,report),0,{task:'idle'},{}).data
  assert.deepEqual(idle.空闲观察.逆转未来,report.逆转未来)
  Object.assign(g,{phase:'roll',turn:1,steps:0,reverse:false})
  c.room.rev++
  c.emit('update')
  assert.equal(decision().逆转未来,undefined)
  const rows=readFileSync(journal.file,'utf8').trim().split('\n').map(line=>JSON.parse(line))
  assert.deepEqual(rows.map(r=>r.reverse?.状态),['下次掷骰反向','反向移动',undefined])
  assert.doesNotMatch(JSON.stringify([idle,rows]),/wire-id-|同学/)
})

test('winter pieces are independent, have six reactions and respect occupied seats',()=>{
  const {c,p,q}=table()
  assert.deepEqual(pieces.slice(30),['冬日蕾姆','冬日喜多川海梦'])
  assert.equal(pieces[4],'蕾姆')
  assert(catalog.updates.some(row=>row.id==='#0079' && row.title.includes('冬日蕾姆')))
  assert.equal(Object.keys(catalog.stickers).length,6)
  for(const id of [30,31]) {
    assert.equal(freePiece(c,id),id)
    assert.deepEqual(stickerLabels(id),catalog.stickers)
  }
  p.piece=30
  q.piece=31
  for(const id of [30,31])assert(![30,31].includes(freePiece(c,id)))
  assert.equal(freePiece(c,4),4)
  const view=JSON.parse(situation(c,[]))
  assert.deepEqual(view.玩家.slice(0,2).map(player=>player.棋子),pieces.slice(30))
})

test('the selected server limits new choices even when a winter piece is preferred',()=>{
  const {c,q}=table()
  assert.equal(roster(null).length,32)
  for(const [iteration,count] of [[63,15],[64,16],[65,30],[77,30],[78,30],[79,32],[80,32]]) {
    c.release={iteration}
    assert.equal(roster(c).length,count)
    assert.equal(freePiece(c,31),count===32?31:3)
  }
  for(const [version,count] of [['V20261217_03_PUBLISH',16],['V20261217_04_PUBLISH',30],['V20261222_01_PUBLISH',30],['V20261222_02_PUBLISH',32]]) {
    c.release={version}
    assert.equal(roster(c).length,count)
  }
  c.release=null
  for(const [id,count] of [[1,15],[15,16],[16,30],[29,30],[30,32],[31,32]]) {
    q.piece=id
    assert.equal(roster(c).length,count)
  }
  q.piece=1
  c.user.avatar=30
  assert.equal(roster(c).length,32)
})

test('piece 16 keeps its preference and stickers and uses its new name in the model view',()=>{
  const {c,p}=table()
  assert.equal(freePiece(c,15),15)
  p.piece=15
  assert.notEqual(freePiece(c,15),15)
  assert.equal(pieces[15],'大肥鱼')
  assert.deepEqual(stickerLabels(15),catalog.stickers)
  const view=JSON.parse(situation(c,[]))
  assert.equal(view.玩家[0].棋子,'大肥鱼')
})

test('opening uses only supplied choices, and expired, paused or unowned seats cannot act',()=>{
  const {c,p,g}=table('opening')
  p.diceOffers=['steady','fast','normal']
  p.talents=['architect','banker','medic','comeback']
  g.opening={[p.id]:{rolls:[]}}
  assert.equal(choices(c).length,12)
  assert.equal(localChoice(choices(c)).cmd.item,'steady')
  g.opening[p.id].rolls=[3,3]
  assert.deepEqual(choices(c),[])
  g.phase='roll'
  for (const field of ['auto','bot','out']) {
    p[field]=true
    assert.deepEqual(choices(c),[])
    p[field]=false
  }
  c.room.paused=true
  assert.deepEqual(choices(c),[])
  c.room.paused=false
  c.time=g.deadline
  assert.deepEqual(choices(c),[])
})

test('opening cards are private choices and only a legal triple can be submitted',async()=>{
  const {c,p,q,g}=table('opening')
  g.opening={[p.id]:{rolls:[]}}
  p.talents=['architect','banker','medic','comeback']
  p.diceOffers=['fast','normal','steady']
  p.itemOffers=['permit','parcelPlus','remote']
  q.itemOffers=['freeze','steal','counter']
  const menu=choices(c)
  assert.equal(menu.length,36)
  assert.equal(new Set(menu.map(o=>JSON.stringify(o.cmd))).size,36)
  assert.deepEqual(menu[35].cmd,{action:'openingRoll',item:'steady',value:3,starterItem:'remote'})
  const state=situation(c,menu)
  const {data}=compactState(state,menu.length,{}, {})
  assert.deepEqual(data.道具候选.map(row=>row[0]),['城市建设许可证','恶作剧快递 Plus','遥控骰子'])
  assert.match(data.道具候选[1][1],/45%/)
  assert.equal(data.移动骰候选.length,3)
  assert.deepEqual(data.选项,publicMenu(menu))
  assert.doesNotMatch(state,/资产冻结卡|偷窃卡|反制卡|wire-id-/)
  assert.equal(localChoice(menu).cmd.starterItem,'remote')
  await play(c,c.room.rev,menu[35])
  assert.equal(c.sent[0].starterItem,'remote')
  p.itemOffers=['copy','guard','tax']
  await assert.rejects(play(c,c.room.rev,menu[35]),/局面已变化/)
  assert.equal(c.sent.length,1)
  p.itemOffers=['parcelPlus','parcel','deed']
  c.room.config.rounds=3
  assert.equal(localChoice(choices(c)).cmd.starterItem,'deed')
  delete p.itemOffers
  assert.equal(choices(c).length,12)
  assert(choices(c).every(o=>!Object.hasOwn(o.cmd,'starterItem')))
  assert.equal(JSON.parse(situation(c,choices(c))).道具候选,undefined)
})

test('inventory, defenses, roadblocks and branch previews use the actual snapshot',()=>{
  const {c,p,q,g}=table()
  p.items=['tax','gift','shuffle','block','remote','deed']
  q.items=['reflect']
  const menu=choices(c)
  const taxCard=menu.filter(o=>o.cmd?.item==='tax')
  assert.equal(taxCard.length,2)
  assert.match(taxCard[0].label,/反弹/)
  assert.equal(localChoice(menu).cmd.value,2)
  assert.equal(menu.filter(o=>o.cmd.item==='remote').length,6)
  assert.equal(menu.filter(o=>o.cmd.item==='shuffle').length,10)
  assert(!menu.some(o=>o.cmd.item==='deed'))
  g.itemsUsed=3
  assert(!choices(c).some(o=>o.cmd.action==='use'))
  g.phase='path'
  g.steps=2
  p.pos=3
  assert.match(choices(c)[0].label,/#52/)
  assert.match(choices(c)[1].label,/#42/)
  g.blocks={41:{owner:q.id}}
  assert.match(preview({board:c.board,g,p},3,0),/#41.*路障/)
  g.phase='defense'
  p.spirit='snow'
  p.items=['reflect','counter']
  assert.deepEqual(choices(c).map(o=>o.cmd.item),['snow','reflect','counter','pass'])
})

test('business pricing, rent caps and the separate charge schedules',()=>{
  const {c,p,q,g}=table('buyout')
  g.plots[p.pos]={owner:q.id,level:0}
  p.buyoutsUsed=p.tradesUsed=2
  for (const [round,purchases,trades] of [[19,0,0],[20,1,1],[30,2,2],[40,3,3],[50,3,4]]) {
    g.round=round
    assert.equal(buyoutsLeft(g,p),purchases)
    assert.equal(tradesLeft(g,p),trades)
    assert.equal(choices(c).some(o=>o.cmd.action==='buyout'),purchases>0)
  }
  p.buyoutRound=51
  assert(!choices(c).some(o=>o.cmd.action==='buyout'))
  g.phase='upgrade'
  g.plots[1]={owner:p.id,level:1}
  g.plots[2]={owner:p.id,level:1}
  assert.equal(choices(c).filter(o=>o.cmd.action==='upgrade').length,5)
  g.news='summit'
  p.bonds=[1]
  assert.equal(tax(g,p,11,999),125)
  assert.equal(rentInfo({city:1,rents:[800]},{level:0,doubleRentUntil:15},p,g).rent,1400)
  g.phase='auction'
  g.auction={tileId:1,sellerId:q.id,price:100,bidderId:'rival'}
  assert.equal(choices(c)[0].cmd.value,150)
  g.phase='ballot'
  g.ballot={kind:'greed'}
  c.room.config.mode='last'
  p.cash=90
  assert.deepEqual(choices(c).map(o=>o.cmd.piece),[2])
})

test('Shenzhen prices follow the connected server and the buyer’s current bonds',()=>{
  const {c,p,q,g}=table('buy')
  c.release={iteration:91}
  const buy=()=>choices(c,{trades:false}).find(o=>o.cmd.action==='buy')
  p.bond=0
  p.bonds=[]
  p.pos=1
  assert.match(buy().label,/240$/)
  p.bonds=[0]
  p.cash=192
  for (const id of [1,11,21,31]) {
    p.pos=id
    assert.match(buy().label,/192$/)
  }
  p.cash=191
  assert.equal(buy(),undefined)
  p.cash=372
  assert.equal(localChoice(choices(c,{manual:false,trades:false})).cmd.action,'buy')
  g.news='boom'
  assert.match(buy().label,/230$/)
  delete g.news
  g.quotes[31].price=264
  assert.match(buy().label,/211$/)
  for (const release of [{iteration:90},{version:'V20261225_01_PUBLISH'},undefined]) {
    c.release=release
    p.pos=31
    assert.match(buy().label,/264$/)
    p.pos=1
    assert.match(buy().label,/192$/)
  }
  p.pos=31
  c.board.cities[0].perk='全图地产升级六折，购买全图空地八折'
  assert.match(buy().label,/211$/)
  q.bonds=[0]
  p.bonds=[]
  assert.match(buy().label,/264$/)
})

test('landing and permit upgrades apply the best discount before credit',()=>{
  const {c,p,g}=table('upgrade')
  c.release={iteration:91}
  p.pos=31
  p.bonds=[0]
  p.cash=96
  p.items=['permit']
  g.plots={31:{owner:p.id,level:0},32:{owner:p.id,level:0}}
  const upgrades=()=>choices(c,{trades:false}).filter(o=>o.cmd.action==='upgrade')
  assert.match(upgrades()[0].label,/花费 96/)
  g.news='boom'
  assert.match(upgrades()[0].label,/花费 96/)
  g.news='develop'
  assert.match(upgrades()[0].label,/花费 80/)
  delete g.news
  p.buildCredit=80
  p.cash=16
  assert.match(upgrades()[0].label,/花费 16/)
  g.phase='roll'
  const permit=()=>choices(c,{manual:false,trades:false}).find(o=>o.cmd.item==='permit' && o.cmd.value===31)
  assert.match(permit().label,/花费 16/)
  p.cash=15
  assert.equal(permit(),undefined)
  p.cash=300
  c.release={iteration:90}
  assert.match(permit().label,/花费 56/)
})

test('Shenzhen hints quote the acting seat and never reduce a transfer price',t=>{
  const {c,p,q,g}=table('buy',1)
  c.release={iteration:91}
  const dir=mkdtempSync(join(tmpdir(),'friends-shenzhen-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  c.journal=new Journal(dir,c,()=>{})
  q.pos=31
  q.cash=200
  q.bonds=[0]
  g.plots={1:{owner:q.id},2:{owner:q.id},4:{owner:q.id}}
  const report=()=>observeWait(c,Date.now()-3000)
  const hints=()=>compactState(situation(c,[],false,null,report()),0,{task:'idle'},{}).data.百科.相关规则
  assert.equal(report().购地.含税实付,192)
  assert.equal(report().购地.买后现金,8)
  assert.equal(report().购地.净资产即时变化,0)
  assert(hints().some(s=>/全图空地八折.*升级六折/.test(s)))
  q.cash=1000
  c.release={iteration:90}
  assert.equal(report().购地.含税实付,240)
  assert(hints().some(s=>/仅深圳空地八折/.test(s)))
  c.release={iteration:91}
  g.phase='buyout'
  g.plots[31]={owner:p.id,level:0}
  g.quotes[31]={price:264,proceeds:264}
  assert.equal(report().购地.含税实付,357)
  assert.equal(report().购地.税额,93)
  g.turn=0
  p.pos=31
  p.bonds=[0]
  g.plots={1:{owner:p.id},2:{owner:p.id},4:{owner:p.id},31:{owner:q.id,level:0}}
  assert.match(choices(c)[0].label,/收购含税.*357/)
  g.phase='auction'
  g.auction={tileId:31,sellerId:q.id,price:264}
  assert.match(choices(c)[0].label,/出价 264 含税 357/)
  g.phase='roll'
  delete g.auction
  const offer=choices(c).find(o=>o.cmd?.extra?.ask.plot===31 && !o.cmd.extra.give.plot)
  assert.equal(offer.cmd.extra.give.cash,264)
  assert.match(offer.label,/税 93/)
})

test('the announced rent increase adds to the business base before caps and crisis',()=>{
  const {c,p,g}=table()
  const rent=(id,plot={level:0})=>rentInfo(c.board.tiles[id],plot,p,g).rent
  c.room.config.mode='last'
  g.round=26
  assert.equal(rent(2),200)
  for (const [pct,value] of [[5,210],[10,220],[15,230],[20,240],[25,250],[30,260]]) {
    g.rentBoostPct=pct
    assert.equal(rent(2),value)
  }
  assert.equal(rent(2,{level:1}),572)
  assert.equal(rent(2,{level:2,business:'bank'}),624)
  assert.equal(rent(1,{level:2,business:'park'}),422)
  p.bonds=[1]
  const villa={level:2,business:'villa'}
  assert.equal(rent(16),340)
  assert.equal(rent(16,villa),1360)
  p.streetUntil=[6,6]
  assert.equal(rent(2),360)
  assert.equal(rent(16),400)
  assert.equal(rent(16,villa),1400)
  g.round=28
  g.news='crisis'
  assert.equal(rent(16,villa),840)
  assert.equal(rent(16,{...villa,sealedUntil:6}),0)
  delete p.streetUntil
  assert.equal(rent(16,villa),816)
  assert.equal(rent(16,{...villa,doubleRentUntil:6}),840)
})

test('only boosted games suppress double rent on a capped plot in both menus',()=>{
  const {c,p,q,g}=table()
  c.room.config.mode='last'
  g.round=26
  p.items=['doubleRent']
  p.streetUntil=[6,6]
  p.bonds=[1]
  g.plots={
    1:{owner:p.id,level:0}, 2:{owner:p.id,level:0},
    4:{owner:p.id,level:0,doubleRentUntil:6}, 6:{owner:p.id,level:0,sealedUntil:6},
    8:{owner:q.id,level:0}, 16:{owner:p.id,level:2,business:'villa'}
  }
  const targets=manual=>choices(c,{manual,trades:false})
    .filter(o=>o.cmd?.action==='use' && o.cmd.item==='doubleRent').map(o=>o.cmd.value)
  for (const manual of [true,false]) {
    c.release=catalog.release
    g.rentBoostPct=30
    assert.deepEqual(targets(manual),[2])
    assert.match(choices(c,{manual,trades:false}).find(o=>o.cmd?.item==='doubleRent').label,/360.*400/)
    delete p.streetUntil
    assert.deepEqual(targets(manual),[1,2,16])
    p.streetUntil=[6,6]
    g.rentBoostPct=0
    assert.deepEqual(targets(manual),[1,2,16])
    delete g.rentBoostPct
    for (const release of [catalog.release,{iteration:89},undefined]) {
      c.release=release
      assert.deepEqual(targets(manual),[1,2,16])
    }
  }
})

test('model views and private replay use the current rent percentage without changing the actual payment',t=>{
  const {c,p,q,g}=table()
  const dir=mkdtempSync(join(tmpdir(),'friends-rent-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=c.journal=new Journal(dir,c,()=>{})
  c.room.config.mode='last'
  Object.assign(g,{round:26,rentBoostPct:30,turnUpkeep:300})
  p.items=['doubleRent']
  g.plots[2]={owner:p.id,level:0}
  g.cues=[{kind:'rent',actor:q.id,target:p.id,amount:89}]
  const decision=()=>{
    const menu=choices(c)
    return compactState(situation(c,menu),menu.length,{},{}).data
  }
  c.emit('update')
  const boosted=decision()
  assert.equal(boosted.本轮租金涨幅,30)
  assert.equal(boosted.本轮生活费,300)
  assert.match(boosted.百科.相关规则[0],/阶梯涨租/)
  assert(boosted.地产.some(row=>row.includes('深圳湾') && row.includes('260租')))
  c.room.rev++
  c.release={iteration:89}
  c.board.items.find(it=>it.id==='doubleRent').desc='指定名下地产翻倍'
  delete g.rentBoostPct
  g.cues=[]
  c.emit('update')
  const legacy=decision()
  assert.equal(legacy.本轮租金涨幅??0,0)
  assert.match(legacy.百科.相关规则[0],/指定名下地产翻倍/)
  assert.doesNotMatch(JSON.stringify(legacy.百科),/阶梯涨租/)
  assert(legacy.地产.some(row=>row.includes('深圳湾') && row.includes('200租')))
  const rows=readFileSync(journal.file,'utf8').trim().split('\n').map(line=>JSON.parse(line))
  assert.deepEqual(rows.map(row=>row.rentBoostPct??0),[30,0])
  assert.deepEqual(rows.map(row=>row.metrics.income),[89,89])
  assert.doesNotMatch(JSON.stringify([boosted,rows]),/wire-id-|同学/)
})

test('observed purchase estimates use the same rent as the active player',()=>{
  const {c,g}=table('buy',1)
  c.room.config.mode='last'
  g.round=26
  g.rentBoostPct=30
  const report=observeWait(c,Date.now()-3000)
  assert.equal(report.购地.常规租金参考,260)
  const idle=compactState(situation(c,[],false,null,report),0,{task:'idle'},{}).data
  assert.equal(idle.本轮租金涨幅,30)
  delete g.rentBoostPct
  assert.equal(observeWait(c,Date.now()-3000).购地.常规租金参考,200)
})

test('only the server-confirmed first withdrawal allows a fresh negotiation',async t=>{
  const {c,p,q,u,g}=table()
  const dir=mkdtempSync(join(tmpdir(),'friends-retry-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=c.journal=new Journal(dir,c,()=>{})
  p.items=['guard']
  const starters=()=>choices(c).filter(o=>o.cmd?.item==='offer' && !o.cmd.nonce)
  const offer=starters().find(o=>o.cmd.playerId===q.id)
  const pending={...offer.cmd.extra,from:p.id,to:q.id,initiator:p.id,id:'original',expires:5000}
  p.tradeSent=g.round
  g.trades=[pending]
  c.release={iteration:84}
  assert.doesNotMatch(choices(c)[0].label,/可再发/)
  c.release=catalog.release
  const first=choices(c)[0]
  assert.match(first.label,/撤回报价.*可再发一次/)
  await play(c,c.room.rev,first)
  assert.equal(starters().length,0)
  assert.equal(c.sent[0].nonce,'original')
  c.room.rev++
  g.trades=[]
  // Rejection, timeout and acceptance keep the send lock.
  assert.equal(starters().length,0)
  p.tradeDone=g.round
  assert.equal(starters().length,0)
  delete p.tradeDone
  delete p.tradeSent
  p.tradeRetryRound=g.round
  c.emit('update')
  const retry=starters().find(o=>o.cmd.playerId===u.id)
  assert.match(retry.label,/再报价.*最后一次/)
  assert.equal(retry.cmd.nonce,undefined)
  const info=JSON.parse(situation(c,choices(c))).经营
  assert(info.本轮已发起)
  assert.match(info.本回合重报,/再发起一次/)
  g.trades=[{...pending,id:'second',to:u.id}]
  p.tradeSent=g.round
  c.room.rev++
  c.emit('update')
  assert.match(choices(c)[0].label,/不能再发/)
  await assert.rejects(play(c,c.room.rev,first),/局面已变化/)
  g.trades=[]
  assert.equal(starters().length,0)
  assert.equal(JSON.parse(situation(c,choices(c))).经营.本回合重报,'已用完')
  assert.deepEqual(readFileSync(journal.file,'utf8').trim().split('\n').map(s=>JSON.parse(s).tradeRetry),['granted','used'])
  g.round++
  assert.match(starters()[0].label,/公开报价/)
  g.trades=[{...pending,initiator:q.id}]
  assert.match(choices(c).find(o=>o.cmd?.item==='cancel').label,/撤回还价/)
})

test('new offers are bounded by tax, turn, quota and cards, and cannot replace a required action',()=>{
  const {c,p,q,g}=table()
  g.plots[1]={owner:p.id,level:0}
  g.plots[2]={owner:q.id,level:0}
  p.items=['deed']
  q.items=['gift']
  const menu=choices(c)
  const offers=menu.filter(o=>o.cmd.item==='offer')
  assert(offers.length>0 && offers.length<=6)
  assert(offers.every(o=>!o.cmd.nonce))
  assert.equal(localChoice(menu).cmd.action,'roll')
  const swap=offers.find(o=>o.cmd.extra.deed)
  assert.equal(swap.cmd.extra.give.plot,1)
  assert.equal(swap.cmd.extra.ask.plot,2)
  assert.equal(swap.cmd.extra.give.cash,g.quotes[2].price-g.quotes[1].price)
  assert(!swap.cmd.extra.give.item && !swap.cmd.extra.ask.item)
  const sale=offers.find(o=>o.cmd.extra.give.item==='deed')
  assert.equal(sale.cmd.extra.deed,false)
  assert.equal(sale.cmd.extra.ask.cash,280)
  p.tradeSent=g.round
  assert(!choices(c).some(o=>o.cmd.item==='offer'))
  p.tradeSent=0
  g.turn=1
  assert.deepEqual(choices(c),[])
  g.turn=0
  p.tradesUsed=2
  assert(!choices(c).some(o=>o.cmd.item==='offer'))
  p.tradesUsed=0
  g.endsAt=c.now()+30000
  assert(!choices(c).some(o=>o.cmd.item==='offer'))
})

test('all distinct cards can be bought and sold manually, with bounded model choices',()=>{
  const {c,p,q}=table('buy')
  const ids=c.board.items.map(it=>it.id).sort()
  p.items=q.items=['gift',...ids,'forceAuction']
  const deals=manual=>choices(c,{manual}).filter(o=>o.cmd?.item==='offer' && o.cmd.playerId===q.id).map(o=>o.cmd.extra)
  const manual=deals(true), auto=deals(false)
  for (const side of ['give','ask']) {
    const cards=offers=>offers.map(x=>x[side].item).filter(Boolean).sort()
    assert.deepEqual(cards(manual),ids)
    const count=cards(auto).length
    assert(count>0 && count<=3)
  }
  assert.equal(manual.find(x=>x.ask.item==='forceAuction').give.cash,585)
  assert.equal(manual.find(x=>x.give.item==='forceAuction').ask.cash,315)
  c.release={version:catalog.release.version}
  assert.equal(deals(true).find(x=>x.ask.item==='forceAuction').give.cash,585)
  p.items=q.items=['forceAuction','deed','gift']
  c.release={iteration:85}
  assert.deepEqual(deals(true).map(x=>x.ask.item || x.give.item),['gift','gift'])
})

test('forced auction card offers allow acceptance and countering only while the seller owns the card',()=>{
  const {c,p,q,g}=table('roll',1)
  p.items=['forceAuction']
  g.trades=[{id:'buy-card',from:q.id,to:p.id,initiator:q.id,expires:5000,
    give:{cash:585},ask:{item:'forceAuction'},bill:[{fee:0,value:585},{fee:0,value:585}]}]
  const menu=choices(c)
  assert(menu.some(o=>o.cmd.item==='accept' && o.cmd.nonce==='buy-card'))
  assert(menu.some(o=>o.cmd.item==='offer' && o.cmd.nonce==='buy-card' &&
    o.cmd.extra.give.item==='forceAuction' && o.cmd.extra.ask.cash===595))
  assert.equal(localChoice(menu).cmd.item,'cancel')
  c.release={iteration:85}
  assert.deepEqual(choices(c).map(o=>o.cmd.item),['cancel'])
  c.release=catalog.release
  p.items=[]
  assert.deepEqual(choices(c).map(o=>o.cmd.item),['cancel'])
})

test('trade options and gift tips follow the connected server',t=>{
  const {c,p}=table()
  const dir=mkdtempSync(join(tmpdir(),'friends-gift-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=new Journal(dir,c,()=>{})
  p.items=['gift','deed']
  const rules=()=>journal.context().百科
  const options=()=>{
    const menu=choices(c,{manual:false})
    return compactState(situation(c,menu),menu.length,{},{}).data
  }
  assert.match(options().可交易道具,/全部手牌/)
  assert.match(rules().相关规则[0],/12% 扣.*空袋/)
  const gift=c.board.items.find(it=>it.id==='gift')
  gift.desc='随机获得 180～500 金币，金额越高，出现概率越低'
  for(const iteration of [86,87,88]) {
    c.release={iteration}
    assert.match(options().可交易道具,/全部手牌/)
    assert.match(rules().相关规则[0],/180～500/)
    assert.doesNotMatch(JSON.stringify(rules()),/12% 扣|空袋/)
  }
  gift.desc='打开福袋，获得 180 现金'
  for(const release of [{iteration:85},{version:'unrecognized'},undefined]) {
    c.release=release
    assert.match(options().可交易道具,/仅普通道具/)
    assert.match(rules().相关规则[0],/180 现金/)
    assert.doesNotMatch(JSON.stringify(rules()),/180～500|全部道具都能交易|契约本身也能直接买卖/)
  }
})

test('a risky gift stays manual without restricting sales or safe uses',()=>{
  const {c,p}=table()
  const open=o=>o.cmd?.action==='use' && o.cmd.item==='gift'
  const automatic=()=>choices(c,{manual:false})
  p.items=['gift']
  c.room.config.mode='last'
  p.cash=299
  for(const release of [catalog.release,{version:catalog.release.version},undefined]) {
    c.release=release
    const option=choices(c).find(open)
    assert.match(option.label,/可能破产/)
    assert.equal(option.risk,true)
    assert.equal(automatic().some(open),false)
    assert.equal(localChoice(automatic()).cmd.action,'roll')
  }
  c.release=catalog.release
  assert(automatic().some(o=>o.cmd?.extra?.give?.item==='gift'))
  for(const [mode,cash] of [['last',300],['rounds',0],['time',0]]) {
    c.room.config.mode=mode
    p.cash=cash
    assert(automatic().some(open))
    assert.doesNotMatch(choices(c).find(open).label,/可能破产/)
  }
  c.room.config.mode='last'
  c.board.items.find(it=>it.id==='gift').desc='随机获得 180～500 金币'
  for(const release of [{iteration:86},{iteration:87},{iteration:88},undefined]) {
    c.release=release
    assert(automatic().some(open))
  }
})

test('gift advice requires an available card and a risk of elimination',()=>{
  const {c,q,g}=table('roll',1)
  c.room.config.mode='last'
  q.items=['gift']
  q.cash=299
  const observe=()=>observeWait(c,Date.now()-4000)
  const risk=observe()
  assert(risk.福袋风险)
  assert.match(quickHint(risk),/福袋.*破产/)
  q.cash=300
  assert(!observe().福袋风险)
  q.cash=299
  g.itemsUsed=3
  assert.equal(observe(),undefined)
})

test('gift events distinguish income, empty bags and the actual loss at elimination',()=>{
  const {c,p,g}=table()
  const before=structuredClone(c.room)
  c.room.rev++
  const event=cue=>{
    g.cues=[{kind:'gift',actor:p.id,...cue}]
    return tableEvents(before,c.room,c.board).find(e=>e.kind==='gift')
  }
  assert.match(event({amount:417}).text,/福袋.*417/)
  for(const [cue,label,out] of [
    [{detail:'loss',amount:-300},/扣除 300 金币/,false],
    [{detail:'empty'},/空福袋/,false],
    [{detail:'loss',amount:-41},/扣除 41 金币.*破产出局/,true],
    [{detail:'loss'},/破产出局/,true]
  ]) {
    p.out=out
    const e=event(cue)
    assert.match(e.text,label)
    if(out) assert.doesNotMatch(e.text,/空福袋/)
    assert.equal(e.priority,1)
    assert.notEqual(eventReply(e,'auto',c.room,p.id)?.sticker,'praise')
  }
})

test('a final gift penalty remains in the private replay without counting as rent',t=>{
  const {c,p,q,g}=table()
  const dir=mkdtempSync(join(tmpdir(),'friends-gift-review-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=new Journal(dir,c,()=>{})
  c.room.config.mode='last'
  p.cash=g.worth[p.id]=41
  c.emit('update')
  c.room.rev++
  p.cash=g.worth[p.id]=0
  p.out=true
  g.phase='over'
  g.winners=[q.id]
  g.log=[p.name+' 支付福袋罚金 41',p.name+' 破产出局']
  g.cues=[{kind:'gift',actor:p.id,amount:-41,detail:'loss'}]
  c.emit('update')
  const review=journal.reviewInput()
  assert.equal(review.付租,0)
  assert.equal(review.收租,0)
  assert.match(review.关键轮次[0].主要事件,/福袋罚金 41.*破产出局/)
  const frame=JSON.parse(readFileSync(journal.file,'utf8').trim().split('\n').at(-1))
  assert.equal(frame.cues[0].amount,-41)
  assert.equal(frame.cues[0].detail,'loss')
  assert.doesNotMatch(JSON.stringify([frame,review]),/wire-id-|同学/)
})

function negotiation() {
  const fixture=table('roll',1), {c,p,q,u,g}=fixture
  p.items=['tax']
  p.tradesUsed=2
  p.tradeSent=g.round
  const give={cash:50}, ask={item:'tax'}, bill=[{market:0,fee:0},{market:0,fee:0}]
  const deal={from:q.id,to:p.id,initiator:q.id,id:'wire-token',expires:8000,bill,give,ask,
    history:[{from:p.id,to:q.id,bill,give:ask,ask:{cash:52}}]}
  g.trades=[deal,{...deal,id:'other-token',from:u.id,to:q.id,initiator:u.id}]
  return {...fixture,deal}
}

test('public quotes and counters are seat-labelled, expire together and keep the incoming token local',async()=>{
  const {c,p,q,g,deal}=negotiation()
  c.release={iteration:75}
  const before=JSON.stringify(c.room)
  const menu=choices(c), view=receivedTrade(c)
  assert.equal(view.上次.我收,'52 金币')
  assert.equal(view.最新.我收,'50 金币')
  assert.equal(publicTrades(c).length,2)
  assert.equal(publicTrades(c)[1].最新.报价席位,3)
  assert.deepEqual(publicTrades(c)[0].历史,[publicTrades(c)[0].上次])
  assert.equal(JSON.parse(situation(c,menu,false)).公开报价[0].历史,undefined)
  assert.doesNotMatch(situation(c,menu,false)+JSON.stringify(publicMenu(menu)),/wire-|token|同学|nonce/)
  assert.equal(JSON.stringify(c.room),before)
  assert.equal(c.sent.length,0)
  assert.equal(localChoice(menu).cmd.item,'cancel')
  const counter=menu.find(o=>o.cmd.item==='offer')
  assert.equal(counter.cmd.playerId,q.id)
  assert.equal(counter.cmd.nonce,deal.id)
  assert.equal(counter.cmd.extra.give.item,'tax')
  assert.notEqual(counter.cmd.extra.ask.cash,50)
  assert.equal(counter.expires,deal.expires)
  assert(menu.some(o=>o.cmd.item==='accept'))
  await play(c,c.room.rev,counter)
  assert.equal(c.sent[0].nonce,deal.id)
  c.room.paused=true
  c.room.pausedAt=2000
  c.time=9500
  assert.equal(receivedTrade(c).剩余秒数,6)
  c.room.paused=false
  g.trades.push({...deal,id:'later',expires:20000})
  assert.deepEqual(choices(c),[])
  await assert.rejects(play(c,c.room.rev,counter),/局面已变化/)
  g.trades=[{...deal,id:'replacement',expires:20000}]
  await assert.rejects(play(c,c.room.rev,counter),/局面已变化/)
  q.tradesUsed=2
  assert.deepEqual(choices(c).map(o=>o.cmd.item),['cancel'])
  q.tradesUsed=0
  p.items=[]
  assert.deepEqual(choices(c).map(o=>o.cmd.item),['cancel'])
})

test('card references follow the initiator, not the most recent speaker',()=>{
  const {c,p,q,g}=table()
  p.items=['double']
  q.items=['counter']
  const starters=()=>choices(c).filter(o=>o.cmd.item==='offer' && o.cmd.playerId===q.id)
  const buy=starters().find(o=>o.cmd.extra.ask.item==='counter')
  const sell=starters().find(o=>o.cmd.extra.give.item==='double')
  assert.equal(buy.cmd.extra.give.cash,260)
  assert.equal(sell.cmd.extra.ask.cash,126)
  assert.equal(buy.risk,false)
  assert.equal(sell.risk,false)
  assert(!choices(c).some(o=>o.cmd.item==='prepare'))
  assert.equal(localChoice(choices(c)).cmd.action,'roll')
  p.tradeSent=g.round
  const give={item:'counter'}, ask={item:'double',cash:135}
  const bill=[{market:0,fee:0,value:260},{market:0,fee:0,value:261}]
  const x={id:'wire-token',initiator:p.id,from:q.id,to:p.id,give,ask,bill,expires:17000,
    history:[{from:p.id,to:q.id,give:ask,ask:give,bill:[bill[1],bill[0]]}]}
  g.trades=[x]
  const menu=choices(c)
  assert(menu.some(o=>o.cmd.item==='accept'))
  assert(menu.some(o=>o.cmd.extra?.give.cash===134 && o.cmd.extra.ask.cash===0))
  assert.equal(publicTrades(c)[0].最新.建议补差,134)
  assert.equal(publicTrades(c)[0].上次.建议补差,134)
  c.user={id:q.id}
  assert.equal(publicTrades(c)[0].最新.建议补差,134)
  c.user={id:p.id}
  x.bill[0].value=100
  assert(!choices(c).some(o=>o.cmd.item==='accept'),'old card valuation must be requoted')
})

test('warnings start beyond 20%, while both 50% limits are inclusive',()=>{
  const {c,q,deal}=negotiation()
  for (const [cash,legal,risk] of [[64,false],[65,true,true],[103,true,true],[104,true,false],
      [130,true,false],[156,true,false],[157,true,true],[195,true,true],[196,false]]) {
    deal.give.cash=cash
    const menu=choices(c), accept=menu.find(o=>o.cmd.item==='accept')
    assert.equal(!!accept,legal,'bid '+cash)
    if (!legal) continue
    assert.equal(accept.risk,risk)
    assert.equal(accept.label.includes('价格风险'),risk)
    const context=JSON.parse(situation(c,menu,false))
    assert.match(context.交易定价,/70%.*130%.*20%/)
    assert.equal(context.收到报价.最新.建议补差,130)
    assert.equal(context.公开报价[0].最新.实际补差,cash)
    assert.equal(!!context.收到报价.最新.价格风险,risk)
    assert.equal(!!context.选项[menu.indexOf(accept)].risk,risk)
    assert.doesNotMatch(JSON.stringify(context),/wire-|token|nonce/)
    assert.equal(localChoice(menu).cmd.item,'cancel')
    assert(menu.filter(o=>o.cmd.item==='offer').every(o=>o.cmd.nonce===deal.id &&
      o.cmd.extra.ask.cash>=65 && o.cmd.extra.ask.cash<=195 && o.cmd.extra.ask.cash!==cash))
  }
  deal.give.cash=130
  const counters=choices(c).filter(o=>o.cmd.item==='offer')
  assert.deepEqual(counters.map(o=>o.cmd.extra.ask.cash).sort((a,b)=>a-b),[65,104,120,140,156,195])
  assert.deepEqual(counters.filter(o=>o.risk).map(o=>o.cmd.extra.ask.cash).sort((a,b)=>a-b),[65,195])
  q.cash=100
  assert(!choices(c).some(o=>o.cmd.item==='accept'))
  assert(choices(c).some(o=>o.cmd.extra?.ask.cash===100 && o.risk))
  q.cash=64
  assert.deepEqual(choices(c).map(o=>o.cmd.item),['cancel'])
})

test('odd recommendations, equal assets, large differences and older hosts',()=>{
  const {c,p,q,g}=table()
  q.items=['gift']
  const first=()=>choices(c).find(o=>o.cmd.item==='offer' && o.cmd.playerId===q.id)
  assert.equal(first().cmd.extra.give.cash,195)
  p.cash=97
  assert.equal(first(),undefined)
  p.cash=98
  assert.equal(first().cmd.extra.give.cash,98)
  assert(first().risk)
  p.cash=2000
  for (const iteration of [73,74,75]) {
    c.release={iteration}
    assert.equal(first().cmd.extra.give.cash,75)
    assert(!first().risk)
  }
  c.release=catalog.release
  q.items=[]
  p.items=['deed']
  g.plots[1]={owner:p.id}
  g.plots[11]={owner:q.id}
  g.quotes[1].price=g.quotes[11].price=240
  g.trades=[{id:'wire-id',initiator:p.id,from:q.id,to:p.id,expires:5000,deed:true,
    give:{plot:11},ask:{plot:1},bill:[{market:240,fee:0,sale:1},{market:240,fee:0,sale:1}]}]
  assert(choices(c).some(o=>o.cmd.item==='accept'))
  assert(!choices(c).some(o=>o.cmd.item==='offer'))
  g.trades[0].ask.cash=1
  assert(!choices(c).some(o=>o.cmd.item==='accept'))
  g.trades[0].ask.cash=600
  g.trades[0].bill[0].market=g.quotes[11].price=640
  assert(choices(c).some(o=>o.cmd.item==='accept' && o.risk))
})

test('deed negotiation retains the original initiator and only accepts a fresh property bill',()=>{
  const {c,p,q,g}=table('roll',1)
  g.plots[1]={owner:p.id,level:0}
  g.plots[2]={owner:q.id,level:0}
  p.items=['deed']
  p.tradeSent=g.round
  const give={plot:2},ask={plot:1,cash:g.quotes[2].price-g.quotes[1].price}
  const bill=[2,1].map(id=>({fee:0,market:g.quotes[id].price,sale:1}))
  const x={id:'bid',from:q.id,to:p.id,initiator:p.id,expires:9000,give,ask,bill,deed:true}
  g.trades=[x]
  assert(choices(c).some(o=>o.cmd.item==='accept'))
  assert(choices(c).some(o=>o.cmd.item==='offer' && o.cmd.extra.deed && o.cmd.nonce==='bid'))
  g.sales={2:2}
  assert(!choices(c).some(o=>o.cmd.item==='accept'))
  p.items=[]
  assert.deepEqual(choices(c).map(o=>o.cmd.item),['cancel'])
  x.from=p.id
  x.to=q.id
  assert.match(choices(c)[0].label,/撤回/)
  assert.deepEqual(choices(c,{manual:false}),[])
})

test('passive observations never take another seat or disclose its wire choices',()=>{
  const {c,q,g}=table('roll',1)
  q.items=['magnet','freeze']
  g.parcels=[{holder:q.id,actionsLeft:2}]
  const state=JSON.stringify(c.room)
  const report=observeWait(c,Date.now()-5000)
  assert.deepEqual(report.磁铁可选目标席位,[1,3])
  assert.doesNotMatch(JSON.stringify(report),/wire-|nonce|playerId/)
  assert.deepEqual(choices(c),[])
  assert.equal(JSON.stringify(c.room),state)
  assert.deepEqual(c.sent,[])
})

test('negotiation protects the opening bidder’s turn through a counteroffer and expiry',()=>{
  const {c,g,p,q,deal}=negotiation()
  c.release={iteration:73}
  g.turn=0
  deal.initiator=p.id
  p.tradesUsed=0
  assert(choices(c).every(o=>o.cmd.action==='trade'))
  assert(choices(c).some(o=>o.cmd.item==='accept'))
  c.time=deal.expires
  assert.deepEqual(choices(c),[])
  g.trades=[]
  c.room.rev++
  g.deadline=c.time+30000
  assert(choices(c).some(o=>o.cmd.action==='roll'))
  p.tradeSent=0
  g.phase='moving'
  q.items=['gift']
  assert.deepEqual(choices(c),[])
  g.phase='roll'
  g.trades=[{...deal,initiator:q.id,expires:c.time+1000}]
  assert(choices(c).some(o=>o.cmd.action==='roll'))
})

function pilotFor(t,c,config={},random=()=>0.5,ask=async()=>assert.fail('unexpected model request')) {
  const pilot=new Pilot(c,()=>{},ask,undefined,random)
  const options={...structuredClone(defaults),idleSeconds:0,chatRate:0,stickerRate:0,...config}
  pilot.start(options,'')
  clearInterval(pilot.timer)
  t.after(()=>pilot.stop())
  return pilot
}
const mockModel={provider:'custom',endpoints:{custom:'http://127.0.0.1:1234/v1'},models:{custom:'offline-test'}}
const hello=(c,q)=>c.receive({type:'chat',code:c.room.code,playerId:q.id,text:'你好'})

test('a model can choose a flagged legal offer and review its numeric risk without disclosing tokens',async t=>{
  const {c,g,p,q,deal}=negotiation()
  deal.give.cash=195
  const dir=mkdtempSync(join(tmpdir(),'friends-trade-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=c.journal=new Journal(dir,c,()=>{})
  c.emit('update')
  const pilot=pilotFor(t,c,mockModel,()=>0,async (_cfg,_key,state)=>{
    const accept=JSON.parse(state).选项.find(o=>o.label.startsWith('接受交易'))
    assert(accept.risk)
    return {choice:accept.choice,reason:'补差明显偏高，作为收款方选择接受。'}
  })
  await pilot.tick()
  assert.equal(c.sent[0].item,'accept')
  assert.equal(c.sent[0].nonce,deal.id)
  assert(!('pricing' in c.sent[0]))
  assert.equal(pilot.records[0].pricing.实际补差,195)
  c.room.rev++
  g.trades=[]
  g.phase='over'
  g.ranking=[p.id,q.id]
  g.winners=[p.id]
  c.emit('update')
  const review=JSON.stringify(journal.reviewInput())
  assert.match(review,/接受报价，补差 195，建议 130，偏差超过 20%/)
  assert.doesNotMatch(review+readFileSync(journal.file,'utf8'),/wire-|token|同学/)
})

test('slider defaults, independent boundaries, single sampling per message, and unfiltered manual chat',async t=>{
  assert.deepEqual([defaults.chatRate,defaults.stickerRate],[65,15])
  for (const [chatRate,stickerRate,expect] of [[0,0,null],[50,50,null],[51,0,'text'],[0,51,'sticker'],[100,0,'text'],[0,100,'sticker']]) {
    const {c,q}=table('roll',1)
    let draws=0
    const pilot=pilotFor(t,c,{chatRate,stickerRate},()=>{draws++;return 0.5})
    hello(c,q)
    for (let i=0;i<6;i++) await pilot.tick()
    assert.equal(c.sent.length,expect?1:0)
    if (expect) assert(c.sent[0][expect])
    assert(draws<=2)
    if (!chatRate && !stickerRate) {
      await c.chat({text:'手动输入'})
      await c.chat({sticker:'wow'})
      assert.deepEqual(c.sent.map(m=>m.text||m.sticker),['手动输入','wow'])
    }
  }
})

test('incoming messages, board reactions, and lobby greetings obey frequency and readChat independently',async t=>{
  const {c,q}=table('roll',1)
  const pilot=pilotFor(t,c,{chatRate:100,readChat:false,reaction:'cheer'})
  hello(c,q)
  await pilot.tick()
  assert.deepEqual(c.sent,[])
  assert.equal(JSON.parse(situation(c,[],false)).最近聊天,undefined)
  c.emit('table',[{actor:2,target:3,kind:'rent',priority:5,text:'付租'}])
  pilot.focus.ready=0
  await pilot.tick()
  assert.match(c.sent[0].text,/租金/)
  for (const rate of [0,50,100]) {
    const {c}=table()
    c.room.game=null
    c.me.pos=undefined
    const pilot=pilotFor(t,c,{chatRate:rate})
    await pilot.tick()
    await pilot.tick()
    assert.equal(c.sent.length,rate===100?1:0)
  }
})

test('an in-flight model has no authority to post after the sliders are switched off',async t=>{
  const {c,q}=table('roll',1)
  const pending=Promise.withResolvers()
  const pilot=pilotFor(t,c,{...mockModel,chatRate:100,stickerRate:100},()=>0,()=>pending.promise)
  hello(c,q)
  const response=pilot.tick()
  pilot.config={...pilot.config,chatRate:0,stickerRate:0}
  pending.resolve({choice:0,text:'不能发送',sticker:'hello'})
  await response
  assert.equal(pilot.calls,1)
  assert.deepEqual(c.sent,[])
})

test('model choice survives muted automatic replies and meter records token use',async t=>{
  const {c}=table('buy')
  const pilot=pilotFor(t,c,mockModel,()=>0,async (_cfg,_key,state,count,social)=>{
    assert.equal(count,2)
    assert.equal(JSON.parse(state).选项[0].choice,1)
    assert.equal(social.chat,false)
    assert.equal(social.sticker,false)
    return {choice:1,text:'不能发送',sticker:'praise',usage:{input:12,output:7,total:19}}
  })
  await pilot.tick()
  assert.equal(pilot.usage.total,19)
  assert.equal(pilot.session.calls,1)
  assert.deepEqual(c.sent.map(m=>m.action),['buy'])
})

test('idle hints ignore the ordinary chat slider, at most once per opportunity',async t=>{
  for (const [chatRate,adviceRate] of [[0,100],[100,0],[50,100],[100,50],[100,100]]) {
    const {c,q,g}=table('roll',1)
    q.items=['magnet']
    g.parcels=[{holder:q.id,actionsLeft:1}]
    const pilot=pilotFor(t,c,{chatRate,adviceRate,idleSeconds:3})
    for (let i=0;i<2;i++) {
      pilot.nextScan=0
      await pilot.tick()
    }
    assert.equal(c.sent.length,adviceRate===100?1:0)
    if (c.sent.length) assert.match(c.sent[0].text,/磁铁/)
  }
})

test('resident skips private rooms, honors the host, and samples an opening reminder only once',async t=>{
  const room={phase:'lobby',count:3,humans:2,bots:1,code:'ABC123'}
  assert.deepEqual(candidates([room,{...room,private:true},{...room,member:true},{...room,count:8}]),[room])
  for (const rate of [0,50,100]) {
    const {c}=table()
    assert.equal(hostRequest(c,{host:true,text:'请所有AI离开'}),'all')
    assert.equal(hostRequest(c,{host:false,text:'请所有AI离开'}),undefined)
    assert.equal(hostRequest(c,{host:true,text:'AI别走'}),undefined)
    const r=c.room
    c.room=null
    const config={...defaults,...mockModel,chatRate:rate}
    const resident=new Resident({c,pilot:{active:true},settings:{config,modelKey:()=>''},log(){}},undefined,()=>0.5)
    resident.set(true)
    clearInterval(resident.timer)
    t.after(()=>resident.set(false))
    r.game=null
    c.room=r
    resident.joinedAt=Date.now()-25000
    await resident.step()
    config.chatRate=100
    await resident.step()
    assert.equal(c.sent.length,rate===100?1:0)
  }
})

test('post-game social sampling does not suppress bounded, account-local review or opening statistics',async t=>{
  for (const chatRate of [0,50,100]) {
    const {c,p,q,g}=table()
    const dir=mkdtempSync(join(tmpdir(),'friends-review-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const journal=c.journal=new Journal(dir,c,()=>{})
    assert.equal(journal.info().entries,catalog.book.length)
    assert.equal(journal.info().edition,catalog.release.edition)
    assert.equal(journal.info().updates[0].number,catalog.updates[0].id)
    const tasks=[]
    const pilot=pilotFor(t,c,{...mockModel,chatRate},()=>0.5,async (_cfg,_key,state,_count,social)=>{
      tasks.push(social.task)
      assert.doesNotMatch(state,/wire-id-|同学|ABC123/)
      if (social.task==='finish') return {text:'恭喜大家'}
      return {review:{turningPoint:'收入',strategy:'保留现金',improvement:'抓住机会',lesson:'先算税费'}}
    })
    p.talent='banker'
    p.die='steady'
    g.cues=[{kind:'rent',actor:p.id,target:q.id,amount:300}]
    g.log=[p.name+' 给 '+q.name+' 付租']
    c.emit('update')
    c.room.rev++
    g.phase='over'
    g.winners=[q.id]
    g.ranking=[q.id,p.id]
    g.cues=[]
    c.emit('update')
    pilot.postUntil=Date.now()+24000
    await pilot.tick()
    await pilot.tick()
    assert.deepEqual(tasks,chatRate===100?['finish','review']:['review'])
    assert.equal(c.sent.length,chatRate===100?1:0)
    assert.match(journal.info().review.text,/先算税费/)
    assert.equal(journal.recent[0].rent,300)
    assert(Buffer.byteLength(journal.notes)<=MEMORY_BYTES)
    assert.doesNotMatch(readFileSync(journal.file,'utf8'),/wire-id-|同学/)
    for (const code of ['ABC124','ABC125','ABC126']) {
      c.room.code=code
      c.room.rev++
      c.emit('update')
    }
    assert.equal(journal.opening('banker','steady').games,4)
  }
})

test('a committed table event and a pending counter are distinct, and neither leaks private IDs',()=>{
  const {c,p,q,g}=negotiation()
  const before=structuredClone(c.room)
  before.game.trades=[]
  c.room.rev++
  const announced=tableEvents(before,c.room,c.board)
  assert.equal(announced.filter(e=>e.kind==='quote').length,2)
  assert(announced.every(e=>!e.priority))
  assert.doesNotMatch(JSON.stringify(announced),/wire-|token|同学/)
  const pending=structuredClone(c.room)
  c.room.rev++
  g.trades=[]
  g.cues=[{actor:p.id,target:q.id,kind:'trade'}]
  assert.deepEqual(tableEvents(pending,c.room,c.board).map(e=>e.kind),['trade'])
})

test('late choices are discarded after a competing state revision or a pause',async t=>{
  for (const pause of [true,false]) {
    const {c}=table('buy')
    const pending=Promise.withResolvers()
    const pilot=pilotFor(t,c,mockModel,()=>0,()=>pending.promise)
    const run=pilot.tick()
    if (pause) pilot.pause()
    else {
      c.room.rev++
      c.emit('update')
    }
    pending.resolve({choice:1,text:'过期的消息'})
    await run
    assert.deepEqual(c.sent,[])
    assert.equal(pilot.usage.pending,0)
  }
})

test('provider failure uses the local fallback without repeating the same purchase',async t=>{
  const {c}=table('buy')
  const pilot=pilotFor(t,c,mockModel,()=>0,async()=>{ throw Object.assign(new Error('模型不可用'),{status:401}) })
  await pilot.tick()
  await pilot.tick()
  assert.equal(pilot.cooldown,Infinity)
  assert.equal(pilot.calls,1)
  assert.deepEqual(c.sent.map(m=>m.action),['buy'])
})

test('seat aliases mask pasted invites, contact details and credential strings without editing the local chat',()=>{
  const {c,q,g}=table()
  q.name='昵称(一)+'
  g.log=[q.name+' 交租金']
  const text='你好 '+q.name+' '+q.id+' https://example.invalid/?room=ABC123#key=hidden-invite person@example.invalid Bearer offline-token'
  c.receive({type:'chat',code:c.room.code,playerId:q.id,text})
  const data=situation(c,choices(c),true)
  assert.doesNotMatch(data,/ABC123|wire-id|昵称|example\.invalid|hidden-invite|offline-token/)
  assert.match(data,/第2席/)
  assert.match(data,/你好/)
  assert.equal(c.chats.at(-1).text,text)
  assert(!JSON.parse(situation(c,choices(c),false)).最近聊天)
})

test('separate accounts on the same host cannot read each other’s replay summaries',t=>{
  const dir=mkdtempSync(join(tmpdir(),'friends-isolation-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {c,g,p}=table('over')
  delete c.user.uid
  g.winners=[p.id]
  const first=new Journal(dir,c,()=>{})
  first.capture()
  const secondGame=table().c
  secondGame.user={id:'second-user'}
  const second=new Journal(dir,secondGame,()=>{})
  assert.notEqual(first.dir,second.dir)
  assert(first.info().review)
  assert.equal(second.info().review,undefined)
})

test('advice is sampled once per meaningful choice, independent of chat, cooldown and polling',async t=>{
  for (const [rate,expected] of [[0,0],[33,0],[51,1],[100,1]]) {
    const {c,q}=table('buy',1)
    q.pos=1
    let draws=0
    const pilot=pilotFor(t,c,{...mockModel,idleSeconds:3,adviceRate:rate},()=>{draws++;return .5},async(_cfg,_key,state,count,social)=>{
      const report=JSON.parse(state).空闲观察
      assert.equal(social.task,'idle')
      assert.equal(count,0)
      assert.equal(report.行动人席位,2)
      return {choice:0,text:'第2席，买下后还剩'+report.购地.买后现金+'现金，先看后面的租金。',usage:{input:22,output:7,total:29}}
    })
    pilot.nextTalk=Date.now()+30000
    for(let n=0;n<4;n++){
      pilot.nextScan=pilot.nextAdvice=0
      pilot.quietSince=Date.now()-5000*(n+1)
      c.time+=1000
      await pilot.tick()
      c.room.rev++
      c.emit('update')
    }
    assert(draws<=1)
    assert.equal(pilot.calls,expected)
    assert.equal(c.sent.length,expected)
    if(expected) {
      assert.match(c.sent[0].text,/乙同学，买下后还剩/)
      assert.equal(pilot.usage.total,29)
    }
  }
})

test('skip model requests on empty waits, managed seats, automated moves, and trade preparation',async t=>{
  for(const kind of ['only-roll','managed','bot','auto','self','preparing','no-time','moving','group']){
    const {c,q,g}=table('roll',kind==='self'?0:1)
    if(kind!=='only-roll') q.items=['magnet']
    if(kind==='managed') c.managed=id=>id===q.id
    if(kind==='bot') q.bot=true
    if(kind==='auto') q.auto=true
    if(kind==='preparing')g.tradePrepareUntil=5000
    if(kind==='no-time')g.deadline=c.time+200
    if(kind==='moving')g.phase='moving'
    if(kind==='group')g.phase='opening'
    assert.equal(observeWait(c,Date.now()-4000),undefined,kind)
    if(kind==='self') continue
    const pilot=pilotFor(t,c,{...mockModel,idleSeconds:1,adviceRate:100})
    pilot.nextScan=0
    await pilot.tick()
    assert.equal(pilot.calls,0,kind)
    assert.equal(c.sent.length,0,kind)
  }
})

test('specific, urgent tips work without any online call, including when chat is muted',async t=>{
  const {c,q,g}=table('roll',1)
  q.items=['magnet']
  g.parcels=[{holder:q.id,actionsLeft:1}]
  const pilot=pilotFor(t,c,{...mockModel,adviceRate:100,idleSeconds:3})
  pilot.nextScan=0
  await pilot.tick()
  assert.equal(pilot.calls,0)
  assert.match(c.sent[0].text,/乙同学.*磁铁.*转手/)
})

test('local cash reserves use the announced fee without removing manual choices',t=>{
  const {c,p,g,q}=table('buy')
  const dir=mkdtempSync(join(tmpdir(),'friends-upkeep-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=c.journal=new Journal(dir,c,()=>{})
  c.room.config.mode='last'
  g.round=32
  g.turnUpkeep=570
  c.emit('update')
  const frame=JSON.parse(readFileSync(journal.file,'utf8').trim())
  assert.equal(frame.turnUpkeep,570)
  const action=()=>localChoice(choices(c)).cmd?.action
  const total=g.quotes[p.pos].price
  p.cash=total+569
  assert(choices(c).some(o=>o.cmd?.action==='buy'))
  assert.equal(action(),'skip')
  assert.equal(compactState(situation(c,choices(c)),choices(c).length,{},{}).data.本轮生活费,570)
  p.cash=total+500+570
  assert.equal(action(),'buy')
  g.phase='auction'
  g.auction={tileId:1,sellerId:q.id,price:100}
  p.cash=680
  assert.equal(localChoice(choices(c)).cmd,null)
  g.phase='shop'
  p.cash=1300
  assert.equal(action(),'skip')
  assert(choices(c).some(o=>o.cmd?.action==='shop'))
  g.turnUpkeep=170
  assert.equal(action(),'shop')
  delete g.turnUpkeep
  g.phase='buy'
  p.cash=total+500
  assert.equal(action(),'buy')
})

test('a legal purchase that would spend the last upkeep money is not recommended',()=>{
  const {c,q,g}=table('shop',1)
  c.room.config.mode='last'
  g.round=32
  g.turnUpkeep=570
  q.cash=599
  const report=observeWait(c,Date.now()-5000)
  assert(report.买得起的道具.length>0)
  assert.equal(report.预留生活费后现金,29)
  assert.match(localHint(report),/570.*先别买/)
  q.cash=2000
  assert.match(localHint(observeWait(c,Date.now()-5000)),/免租/)
})

test('shop advice and prices stay independent of hand size while upkeep remains visible',()=>{
  const {c,q,g}=table('shop',1)
  c.room.config.mode='last'
  g.round=20
  g.turnUpkeep=50
  const empty=observeWait(c,Date.now()-5000)
  assert.ok(empty.买得起的道具.length)
  for(const count of [4,5,9]){
    q.items=Array(count).fill('guard')
    const view=observeWait(c,Date.now()-5000)
    assert.deepEqual(view.买得起的道具,empty.买得起的道具)
    assert.equal(view.本轮生活费,50)
    assert.doesNotMatch(JSON.stringify(view),/手牌税|道具税|商店提示/)
    assert.equal(quickHint(view),'')
    assert.equal(localHint(view),localHint(empty))
  }
})

test('advice in flight cannot post after disabling it, switching turns, or pausing',async t=>{
  for(const cause of ['advice','interval','rev','pause']){
    const {c,q}=table('buy',1)
    q.pos=1
    const pending=Promise.withResolvers()
    const pilot=pilotFor(t,c,{...mockModel,idleSeconds:3,adviceRate:100,chatRate:100},()=>0,()=>pending.promise)
    pilot.nextScan=0
    const run=pilot.tick()
    assert.equal(pilot.calls,1)
    if(cause==='advice')pilot.config.adviceRate=0
    if(cause==='interval')pilot.config.idleSeconds=0
    if(cause==='rev'){c.room.rev++;c.emit('update')}
    if(cause==='pause')pilot.pause()
    pending.resolve({choice:0,text:'不再适用'})
    await run
    assert.deepEqual(c.sent,[])
  }
})

test('model-selected opening equipment reaches the game and the private turn record',async t=>{
  const {c,g,p}=table('opening')
  g.opening={[p.id]:{rolls:[]}}
  p.talents=['rich','collector','lawyer','architect']
  p.diceOffers=['odd','normal','fast']
  p.itemOffers=['gift','guard','reverse']
  let sentCount
  const pilot=pilotFor(t,c,mockModel,()=>0,async(_cfg,_key,state,count)=>{
    sentCount=count
    const view=JSON.parse(state)
    return {choice:view.选项.find(o=>/建筑大师.*极速.*逆转未来/.test(o.label)).choice,text:''}
  })
  g.deadline=c.time+2500
  await pilot.tick()
  assert.equal(sentCount,36)
  assert.equal(c.sent.length,1)
  const {action,item,value,starterItem}=c.sent[0]
  assert.deepEqual({action,item,value,starterItem},{action:'openingRoll',item:'fast',value:3,starterItem:'reverse'})
  assert.equal(pilot.records[0].command.starterItem,'reverse')
  assert.equal(pilot.records[0].choice,36)
  assert.match(pilot.records[0].action,/逆转未来/)
})

test('opening waits for simultaneous choices, but deadlines stay responsive',async t=>{
  const {c,g,p}=table('opening')
  g.opening={[p.id]:{rolls:[]}}
  const pilot=pilotFor(t,c,mockModel,()=>0,async()=>({choice:1,text:''}))
  await pilot.tick()
  assert.equal(pilot.calls,0)
  c.room.rev++
  c.emit('update')
  await pilot.tick()
  assert.equal(pilot.calls,0)
  g.deadline=c.time+2500
  await pilot.tick()
  assert.equal(pilot.calls,1)
  assert.equal(c.sent[0].action,'openingRoll')
})

test('events during movement coalesce into one action, and harmless feedback stays local',async t=>{
  const {c,g}=table('moving')
  const inputs=[]
  const pilot=pilotFor(t,c,{...mockModel,chatRate:100},()=>0,async(_cfg,_key,state)=>{inputs.push(JSON.parse(state));return {choice:1,text:''}})
  for(const [priority,text] of [[2,'落地'],[5,'重租'],[3,'买地']]){
    c.emit('table',[{actor:2,kind:'rent',priority,text}])
    pilot.focus.ready=0
    await pilot.tick()
  }
  assert.equal(pilot.calls,0)
  g.phase='buy'
  c.room.rev++
  c.emit('update')
  await pilot.tick()
  assert.equal(inputs.length,1)
  assert.equal(inputs[0].本次关注,'重租')
  assert.equal(c.sent[0].action,'buy')
  const other=table('roll',1).c
  const local=pilotFor(t,other,{...mockModel,chatRate:100})
  other.emit('table',[{actor:2,kind:'property',priority:3,text:'买地',place:'测试格'}])
  local.focus.ready=0
  await local.tick()
  assert.equal(local.calls,0)
  assert.match(other.sent[0].text,/测试格/)
})

test('single mandatory rolls and the last animation before settlement start no model requests',async t=>{
  const {c,g}=table('roll')
  const pilot=pilotFor(t,c,{...mockModel,chatRate:100})
  await pilot.tick()
  assert.equal(pilot.calls,0)
  assert.equal(c.sent[0].action,'roll')
  g.phase='moving'
  c.emit('table',[{actor:2,kind:'rent',priority:5,text:'刚结算'}])
  pilot.focus.ready=0
  await pilot.tick()
  g.phase='over'
  c.room.rev++
  c.emit('update')
  await pilot.tick()
  assert.equal(pilot.calls,0)
  assert.equal(pilot.focus,null)
})

test('upkeep and trade preparation use the current server snapshot',()=>{
  const {c,g}=table()
  g.turnUpkeep=40
  g.tradePrepareUntil=c.now()+10000
  const data=JSON.parse(situation(c,choices(c),false))
  assert.equal(data.本轮生活费,40)
  assert.equal(data.交易准备剩余秒数,10)
  c.time=g.tradePrepareUntil+1
  assert.deepEqual(choices(c),[])
})

test('a question superseding a tip records its cancellation separately from known usage',async t=>{
  const {c,q}=table('buy',1)
  q.pos=1
  const pilot=pilotFor(t,c,{...mockModel,adviceRate:100,idleSeconds:1,chatRate:100},()=>0,
    async(_cfg,_key,_state,_count,social,signal)=>{
      if(social.task==='idle') return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
      return {choice:0,text:'先看买后的余额。',seenSeq:[social.replySeq],usage:{input:55,output:5,total:60}}
    })
  pilot.nextScan=0
  const run=pilot.tick()
  assert.equal(pilot.usage.byPurpose.操作建议.pending,1)
  hello(c,q)
  await run
  await pilot.tick()
  const usage=pilot.usage
  assert.equal(usage.cancelled,1)
  assert.equal(usage.unknown,1)
  assert.equal(usage.byPurpose.操作建议.cancelled,1)
  assert.equal(usage.byPurpose.操作建议.unknown,1)
  assert.equal(usage.byPurpose.聊天回复.total,60)
  assert.equal(c.chats.at(-1).modelSeen,true)
  assert.match(pilot.records.at(-1).cancelReason,/消息/)
  for(const k of ['total','calls','pending','unknown','cancelled']) {
    assert.equal(Object.values(usage.byPurpose).reduce((n,g)=>n+g[k],0),usage[k])
  }
  assert.equal(c.sent.length,1)
})

test('combined action and reaction count once, even as the room advances on submission',async t=>{
  const {c}=table('buy')
  c.command=async()=>{c.room.rev++;c.emit('update')}
  const pilot=pilotFor(t,c,{...mockModel,chatRate:100},()=>0,
    async()=>({choice:1,text:'',usage:{input:11,output:2,total:13}}))
  c.emit('table',[{actor:2,kind:'rent',priority:5,text:'付租'}])
  await pilot.tick()
  assert.equal(pilot.usage.cancelled,0)
  assert.deepEqual(Object.keys(pilot.usage.byPurpose),['操作决策'])
  assert.equal(pilot.usage.byPurpose.操作决策.total,13)
  assert.equal(pilot.session.total,13)
})

function finalTable(phase='settle',turn=2) {
  const seats=table(phase,turn)
  const {c,p,q,g}=seats
  c.room.config.mode='last'
  p.cash=130
  g.round=25
  g.businessRules=true
  g.turnUpkeep=262
  g.finale=phase==='liquidate'?{}:{start:25,pending:[p.id,q.id]}
  g.plots={31:{owner:p.id,value:265,level:0},34:{owner:p.id,value:600,level:1},11:{owner:q.id,value:400,level:0}}
  g.liquidation=[{tile:31,book:265,proceeds:132},{tile:34,book:600,proceeds:300,loseBond:true}]
  return seats
}

test('a personal liquidation is owner-only, covers the whole bill and never auto-forfeits',async()=>{
  const {c,g,p}=finalTable('liquidate',0)
  g.liquidation.push(g.liquidation[0],null,{tile:11,book:400,proceeds:200},
    {tile:31,book:265,proceeds:200},{tile:0,book:800,proceeds:400})
  const options=choices(c)
  assert.deepEqual(options.map(o=>o.cmd),[{action:'liquidate',value:31},{action:'liquidate',value:34},{action:'skip'}])
  assert.match(options[0].label,/账面 265.*收回 132.*交费余 0/)
  assert.match(options[1].label,/失去.*羁绊/)
  assert.ok(options[1].risk && options[2].risk)
  assert.equal(localChoice(choices(c,{manual:false})).cmd.value,31)
  assert.equal(choices(c,{manual:false}).length,2)
  assert.match(JSON.parse(situation(c,options)).终局决胜.规则,/每局一次/)
  await play(c,c.room.rev,options[0])
  assert.deepEqual(c.sent,[{type:'act',code:c.room.code,rev:c.room.rev,action:'liquidate',value:31}])
  p.cash--
  assert.deepEqual(choices(c,{manual:false}).map(o=>o.cmd.value),[34])
  g.turn=1
  assert.deepEqual(choices(c),[])
  assert.equal(observeWait(c,Date.now()-6000),undefined)
})

test('shared settlement ignores the last mover, requires a pending quote and hides other players’ choices',async()=>{
  const {c,p,q,g}=finalTable()
  const ctl=new Controller({config:defaults})
  ctl.c=c
  const status=ctl.status().room
  assert.equal(ctl.attention(),'待操作')
  assert.equal(status.turn,undefined)
  assert.ok(!status.players.some(x=>x.current))
  assert.equal(status.sharedFee,true)
  assert.equal(c.canGesture,false)
  assert.match(status.finale,/请选择.*2 人待选/)
  const options=choices(c)
  assert.deepEqual(options.map(o=>o.cmd),[{action:'settle',value:31},{action:'settle',value:34}])
  const model=compactState(situation(c,options),options.length,{},{}).data
  assert.equal(model.当前席位,undefined)
  assert.equal(model.终局决胜.本人待选择,true)
  assert.equal(model.终局决胜.待变卖人数,2)
  assert.doesNotMatch(JSON.stringify(model),/wire-id-|待选.*nonce|picks/)
  assert.equal(observeWait(c,Date.now()-6000),undefined)
  g.finale.canDecline=true
  assert.deepEqual(choices(c).at(-1).cmd,{action:'settle',value:0})
  assert.ok(choices(c).at(-1).risk)
  assert.equal(choices(c,{manual:false}).length,2)
  c.room.rev++
  await assert.rejects(play(c,c.room.rev-1,options[0]),/局面已变化/)
  await play(c,c.room.rev,choices(c)[0])
  assert.deepEqual(c.sent.at(-1),{type:'act',code:c.room.code,rev:c.room.rev,action:'settle',value:31})
  g.finale.pending=[q.id]
  assert.deepEqual(choices(c),[])
  assert.equal(ctl.attention(),'')
  assert.match(ctl.status().room.finale,/等待全桌确认/)
  await assert.rejects(play(c,c.room.rev,options[0]),/局面已变化/)
  assert.equal(c.sent.length,1)
  g.finale.pending=[p.id]
  delete g.liquidation
  assert.deepEqual(choices(c),[])
})

test('shared sale is unavailable to watchers, old rooms, paused or ineligible seats, even with stale quotes',()=>{
  for (const change of [
    ({c})=>c.user.id='watcher',({c})=>c.room.paused=true,({c})=>c.status='offline',
    ({p})=>p.rescueUsed=true,({p})=>p.cash=-1,({p})=>p.cash=262,({p})=>p.auto=true,
    ({p})=>p.bot=true,({p})=>p.out=true,({p})=>p.online=false,({g})=>g.deadline=999,
    ({c})=>c.room.config.mode='rounds',({c})=>c.room.config.mode='time',
    ({g})=>delete g.finale,({g})=>delete g.finale.start,({g})=>delete g.businessRules,
    ({g})=>g.finale.pending=[],({g})=>g.liquidation=[{tile:31,book:265,proceeds:133}],
    ({g})=>g.liquidation=[{tile:31,book:600,proceeds:300}]
  ]) {
    const seats=finalTable()
    change(seats)
    assert.deepEqual(choices(seats.c),[],String(change))
  }
})

test('holding uses the current decision window and spending estimates use the live fee',async()=>{
  const {c,p,q,u,g}=finalTable('roll',0)
  delete g.liquidation
  g.finale={start:25,canHold:true}
  p.cash=262
  q.cash=100
  u.out=true
  const hold=()=>choices(c).find(o=>o.cmd?.action==='hold')
  assert.equal(localChoice(choices(c)).cmd.action,'hold')
  assert.match(hold().label,/交费余 0/)
  assert.equal(hold().risk,true)
  await play(c,c.room.rev,hold())
  assert.deepEqual(c.sent[0],{type:'act',code:c.room.code,rev:c.room.rev,action:'hold'})
  p.cash=130
  assert.ok(hold().risk)
  assert.match(hold().label,/还须变卖/)
  assert.equal(localChoice(choices(c)).cmd.action,'roll')
  g.finale.canHold=false
  assert.equal(hold(),undefined)
  g.phase='buy'
  const buy=()=>choices(c).find(o=>o.cmd?.action==='buy')
  p.cash=g.quotes[p.pos].price+261
  assert.ok(buy().risk)
  assert.match(buy().label,/生活费差 1.*轮末结算/)
  p.cash++
  assert.match(buy().label,/预留生活费后余 0/)
  assert.ok(!buy().risk)
  g.finale={mayDefer:true}
  assert.match(JSON.parse(situation(c,choices(c))).终局决胜.规则,/一起交费/)
  g.visit={id:1}
  assert.doesNotMatch(buy().label,/生活费/)
  delete g.visit
  delete g.businessRules
  assert.doesNotMatch(buy().label,/生活费/)
  assert.equal(JSON.parse(situation(c,choices(c))).终局决胜,undefined)
})

test('a resumed journal counts actual rent once and keeps the pre-debit tiebreaker in the client and model review',async t=>{
  const {c,p,q,g}=finalTable()
  const dir=mkdtempSync(join(tmpdir(),'friends-bill-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const journal=c.journal=new Journal(dir,c,assert.fail)
  const payment={kind:'rent',player:p.id,other:q.id,amount:110,paid:140,tile:31}
  g.cues=[{kind:'rent',target:p.id,actor:q.id,amount:140}]
  g.propertyLog=[payment]
  c.emit('update')
  assert.equal(journal.metrics.income,110)
  g.propertyOffset=1
  const balance={kind:'rent',source:'finale',player:p.id,other:q.id,amount:15,tile:31}
  g.propertyLog=[balance]
  g.cues=[]
  c.room.rev++
  c.emit('update')
  assert.equal(journal.metrics.income,125)
  c.removeAllListeners('update')
  const restored=c.journal=new Journal(dir,c,msg=>assert.match(msg,/本地复盘已保存/))
  g.propertyOffset=0
  g.propertyLog=[payment,balance,{kind:'rent',player:q.id,other:p.id,amount:72,paid:88,tile:11}]
  g.phase='over'
  g.winners=[p.id]
  g.finale.bill={round:25,byMerit:true,basis:'同分双骰',fee:262,rows:[
    {id:p.id,cash:130,net:395,rent:125,paid:130,rolls:[[3,4],[5,5]]},
    {id:q.id,cash:130,net:395,rent:125,paid:130,rolls:[[3,4],[2,1]]}]}
  c.room.rev++
  c.emit('update')
  const {history,review}=restored.info()
  assert.equal(history[0].income,125)
  assert.equal(history[0].rent,88)
  assert.equal(history[0].closing.我的扣费前净资产,395)
  assert.equal(history[0].closing.我的实付,130)
  assert.match(review.text,/同分双骰.*扣费前净资产 395/)
  assert.match(review.text,/第 1 席.*实收租金 125.*3 \+ 4，5 \+ 5/)
  const input=await restored.prepareReview(new AbortController().signal)
  const summary=compactState(JSON.stringify(input),0,{task:'review'},{}).data
  assert.equal(summary.终局决胜.判胜依据,'同分双骰')
  assert.doesNotMatch(JSON.stringify([input,review,history]),/wire-id-|甲同学|乙同学/)
  g.finale.bill.basis='wire-id-fake'
  assert.equal(JSON.parse(situation(c,[])).终局决胜,undefined)
  g.finale.bill.basis='现金'
  g.finale.bill.round--
  assert.equal(JSON.parse(situation(c,[])).终局决胜,undefined)
})

test('finale gift warnings and decision context follow the connected server, including reconnects',t=>{
  const {c,p,q,g}=finalTable('roll',0)
  const dir=mkdtempSync(join(tmpdir(),'friends-finale-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  c.journal=new Journal(dir,c,assert.fail)
  g.finale={start:25,canHold:true}
  delete g.liquidation
  p.items=['gift']
  q.items=['gift']
  p.cash=q.cash=280
  const open=o=>o.cmd?.action==='use' && o.cmd.item==='gift'
  const oldVersion=catalog.updates.find(u=>u.id==='#0099').version
  for(const [release,policy] of [
    [catalog.release,'immediate'],...[95,96,97,98,99].map(iteration=>[{iteration},'deferred']),
    [{version:oldVersion},'deferred'],[undefined,'unknown'],[{version:'unknown'},'unknown'],
    [{version:catalog.release.version},'immediate']
  ]) {
    c.release=release
    g.turn=0
    const warning=policy==='deferred'?/欠款/:policy==='unknown'?/可能.*(?:破产|出局)/:/立即出局|破产/
    const gift=choices(c).find(open)
    assert.ok(gift.risk)
    assert.match(gift.label,warning)
    const actions=choices(c,{manual:false})
    assert.ok(!actions.some(open))
    const model=compactState(situation(c,actions),actions.length,{},{}).data
    assert.match(model.终局决胜.规则,warning)
    const guidance=model.百科.相关规则.join(' ')
    assert.match(guidance,warning)
    const text=gift.label+model.终局决胜.规则+guidance
    if(policy==='immediate') {
      assert.match(model.终局决胜.规则,/租金.*快递.*立即出局.*刚好付清/)
      assert.match(model.终局决胜.规则,/净资产.*实收租金.*现金/)
      assert.doesNotMatch(text,/欠款|补租/)
    } else {
      assert.doesNotMatch(text,/立即出局/)
      if(policy==='unknown') assert.doesNotMatch(text,/欠款/)
    }
    g.turn=1
    const report=observeWait(c,Date.now()-4000)
    assert.match(quickHint(report),warning)
    assert.ok(report.当前选项.some(s=>s.includes('收手')))
    const idle=compactState(situation(c,[],false,null,report),0,{task:'idle'},{}).data
    assert.match(idle.空闲观察.福袋风险,warning)
    assert.match(idle.终局决胜.规则,warning)
  }
  assert.deepEqual(c.sent,[])
})

test('parcel risk uses current cash and the host rules, without predicting a future transfer',()=>{
  const {c,p,g}=finalTable('roll',0)
  for(const plus of [true,false]){
    g.parcels=[{holder:p.id,plus,actionsLeft:2}]
    const risk=()=>JSON.parse(situation(c,[])).恶作剧快递[0].风险
    c.release=catalog.release
    c.room.config.mode='last'
    p.cash=plus?500:200
    assert.equal(risk(),undefined)
    p.cash--
    assert.match(risk(),/若此时引爆会立即出局/)
    for(const release of [{iteration:99},undefined]){
      c.release=release
      assert.equal(risk(),undefined)
    }
    c.release=catalog.release
    for(const mode of ['time','rounds']){
      c.room.config.mode=mode
      assert.equal(risk(),undefined)
    }
  }
})

test('a legacy finale receipt keeps its original debt and tiebreaker when viewed on a new host',()=>{
  const {c,p,q,g}=finalTable('over')
  g.winners=[q.id]
  p.out=true
  g.finale.bill={round:25,fee:262,byMerit:true,basis:'无其他欠款',rows:[
    {id:q.id,cash:20,net:120,rent:50,paid:20},
    {id:p.id,cash:-75,net:315,rent:80,paid:0}]}
  const result=JSON.parse(situation(c,[]))
  assert.equal(result.终局决胜.判胜依据,'无其他欠款')
  assert.equal(result.终局决胜.我的实付,0)
  assert.equal(result.终局决胜.轮末账单[1].扣费前现金,-75)
  assert.deepEqual(result.赛后.终局决胜,result.终局决胜)
})

test('an immediate parcel knockout ends the match without reusing the last shared upkeep bill',t=>{
  const {c,p,q,u,g}=finalTable('over')
  const dir=mkdtempSync(join(tmpdir(),'friends-final-parcel-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  c.journal=new Journal(dir,c,()=>{})
  g.round=30
  p.out=u.out=true
  p.cash=u.cash=0
  q.cash=29
  g.plots={}
  g.worth={[p.id]:0,[q.id]:29,[u.id]:0}
  g.winners=[q.id]
  g.ranking=[q.id,p.id,u.id]
  g.cues=[{kind:'unbox',actor:p.id,amount:14,detail:'parcelPlus'}]
  g.finale={start:29,bill:{round:29,fee:426,rows:[
    {id:p.id,cash:440,net:440,rent:100,paid:426},
    {id:q.id,cash:455,net:455,rent:200,paid:426}]}}
  c.emit('update')
  const {history,review}=c.journal.info()
  assert.equal(history[0].closing,undefined)
  assert.equal(history[0].worth,0)
  assert.match(history[0].tip,/快递损失 14/)
  assert.doesNotMatch(review.text,/决胜账单|唯一交清生活费|扣费前净资产/)
  for(const bill of [g.finale.bill,undefined]) {
    g.finale.bill=bill
    const result=JSON.parse(situation(c,[]))
    assert.equal(result.终局决胜,undefined)
    assert.equal(result.赛后.终局决胜,undefined)
    assert.deepEqual(result.赛后.获胜席位,[2])
    assert.deepEqual(choices(c),[])
  }
})
