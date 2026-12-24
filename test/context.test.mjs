import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, decide, requestBody } from '../agent/model.mjs'

const config = {...defaults,provider:'deepseek'}
const prompt = (state,count,social,cfg=config) => {
  const body = requestBody(cfg,JSON.stringify(state),count,social)
  const [system,user] = body.messages
  return {system:system.content,data:JSON.parse(user.content),bytes:Buffer.byteLength(system.content+user.content)}
}
const action = {task:'play',chat:false,sticker:false}
const reply = {...action,chat:true,replySeq:8}
const advise = {task:'idle',chat:true}
const finish = {task:'finish',chat:true}
const review = {task:'review'}
const series = (n,f)=>Array.from({length:n},(_,i)=>f(i+1))

// Synthetic snapshots with the same public fields as situation() and the
// journal. Compare the same snapshots, options and permissions across versions.
function samples() {
  const 玩家=series(4,i=>({席位:i,棋子:'棋子'+i,现金:900+i*50,净资产:2800+i*100,
    位置:'地块'+i,手牌:['免租卡','磁铁卡'],天赋:'建筑师',骰子:'稳健骰',精灵:'雪精灵',羁绊:['城市'+i]}))
  const 地产=series(12,i=>['城市'+Math.ceil(i/3),'地块'+i,(i%4+1)+'席','2级','120租'])
  const 动态=series(5,i=>'第'+(i%4+1)+'席收租'+(100+i)+'金币')
  const 最近聊天=series(12,i=>({序号:i,来源:i%2?'人机':'玩家',发言人:'第'+(i%4+1)+'席',
    棋子:'棋子'+(i%4+1),类型:'文字',内容:'第'+i+'条消息，接下来打算去哪个城市？'}))
  const 百科={资料版本:'测试',最新公告:'与此操作无关的公告',相关更新:'收购次数调整',
    相关规则:['普通收购需要支付税费，留意是否有律师拦截。','每个城市集齐三块地激活羁绊。']}
  const base={我是第几席:1,阶段:'buyout',模式:{mode:'rounds',rounds:12,seconds:30,title:'固定 12 轮'},轮次:11,当前席位:1,
    玩家,地产,动态,最近聊天,百科,经验:'收购前先预留交租现金。',恶作剧快递:[],落点:['城市1','地块1',[60,120,180]],
    全桌事件:[...series(3,i=>({轮次:10,事件:'第'+i+'席购买地块'})),...动态.map(事件=>({轮次:11,事件}))],
    经营:{本回合已用道具:1,剩余普通收购:1,剩余自由交易:2,本轮已发起:false,本轮已成交:false},
    选项:[{choice:1,label:'收购含税 地块1 · 360'},{choice:2,label:'放弃本次操作'}]}
  const social={...base,选项:[]}
  const passive={...social,当前席位:2,经营:undefined,地产:地产.slice(0,3),动态:动态.slice(-2),全桌事件:base.全桌事件.slice(-2)}
  const event={...passive,本次关注:'第2席向第3席支付120租金',百科:undefined,经验:undefined}
  const idle={...passive,空闲观察:{当前进程:'考虑收购',行动人席位:2,剩余完整轮数:1,停留秒数:5,剩余秒数:24,
    购地:{含税实付:360,税额:60,买后现金:640,买后净资产:2940,买后同城地数:3,能配对:true,常规租金参考:120}}}
  const over={...social,阶段:'over',轮次:12,赛后:{获胜席位:[4],我获胜:false,我的净资产:2900,我的地产数:3,
    名次顺序:玩家.map(({席位,净资产})=>({席位,净资产})).reverse()}}
  const result={我的席位:1,模式:'固定 12 轮',总轮数:12,获胜:false,终局净资产:2900,收租:130,付租:430,
    关键轮次:series(6,i=>({轮:i*2,起始净资产:2600+(i-1)*50,净资产:2600+i*50,领先差:-300,
      最低领先差:-350,最高领先差:-250,主要事件:'第1席收租50金币；本次结算净资产+50，领先差-300'}))}
  return {base,social,event,idle,over,result}
}

test('action prompt keeps exact numbered choices, prices, tactical information and current rules',()=>{
  const {base}=samples()
  base.阶段='roll'
  base.选项=series(28,i=>({choice:i,label:'向第2席报价，收地块1 / 付 '+(200+i)+'，税60',risk:'比较余款'}))
  base.收到报价={发起席位:2,最新:{我付:'375金币',我方税:70}}
  base.公开报价=[{报价次数:2,最新:{交付:'地块1'}}]
  base.交易定价='按最初发起人估值，偏离过多有风险。'
  base.交易准备=true
  base.交易准备剩余秒数=8
  base.本轮生活费=40
  base.生活费=30
  base.卡片=['多步题','第一问','上次记忆','当前题目',null,3]
  base.恶作剧快递=[{持有人席位:1,剩余行动数:2}]
  const {system,data}=prompt(base,28,action)
  for (const field of ['选项','收到报价','公开报价','交易定价','交易准备','交易准备剩余秒数','本轮生活费','生活费','经营','卡片','恶作剧快递','地产','落点','经验']) {
    assert.deepEqual(data[field],base[field],field)
  }
  assert.deepEqual(data.百科.相关规则,base.百科.相关规则)
  assert.equal(data.百科.相关更新,base.百科.相关更新)
  assert.equal(data.百科.最新公告,undefined)
  assert.equal(data.最近聊天,undefined)
  assert.equal(data.玩家.行[2][data.玩家.列.indexOf('现金')],base.玩家[2].现金)
  assert.deepEqual(data.玩家.行[2][data.玩家.列.indexOf('手牌')],base.玩家[2].手牌)
  assert.ok(system.includes(config.prompt))
  assert.match(system,/1至28/)
  assert.match(system,/回合末留牌不收费/)
  assert.doesNotMatch(system,/本轮租金涨幅/)
  const boosted=prompt({...base,本轮租金涨幅:30},28,action)
  assert.equal(boosted.data.本轮租金涨幅,30)
  assert.match(boosted.system,/已包含涨幅.*不要重复加算/)
  assert.doesNotMatch(system,/手牌税|超4张每张扣80/)
  assert.doesNotMatch(system,/少数派|贪婪宝箱/)
  const ballot=prompt({...base,阶段:'ballot',模式:{title:'破产淘汰'}},28,action)
  assert.match(ballot.system,/少数派/)
  assert.match(ballot.system,/优先生存/)
  assert.doesNotMatch(ballot.system,/最高获胜/)
})

test('only the actual chat excerpt is marked as read, including a displaced human message',async()=>{
  const {social,event}=samples()
  const text=JSON.stringify({choice:0,text:'知道啦',sticker:'',reason:'回应玩家。'})
  const ask=async(cfg,input,opts)=>{
    let sent
    const result=await decide(cfg,'fixture',JSON.stringify(input),0,opts,undefined,async(_,init)=>{
      sent=JSON.parse(JSON.parse(init.body).messages[1].content)
      return Response.json({choices:[{message:{content:text}}]})
    })
    return {sent,result}
  }
  const {sent,result}=await ask(config,social,reply)
  assert.deepEqual(sent.最近聊天.map(m=>m.序号),[6,7,8])
  assert.deepEqual(result.seenSeq,[6,7,8])
  assert.equal(sent.最近聊天.at(-1).发言人,social.最近聊天[7].发言人)
  for (const out of [await ask({...config,readChat:false},social,reply),await ask(config,event,{chat:true})]) {
    assert.equal(out.sent.最近聊天,undefined)
    assert.equal(out.result.seenSeq,undefined)
  }
  assert.equal(prompt(event,0,{chat:true}).data.本次关注,event.本次关注)
})

test('advice, reactions, end of game and review have separate input boundaries',()=>{
  const {base,event,idle,over,result}=samples()
  assert.equal(prompt(idle,0,advise,{...config,adviceRate:1}).system,prompt(idle,0,advise,{...config,adviceRate:100}).system)
  const tip=prompt({...idle,选项:base.选项,本轮生活费:60},0,advise).data
  assert.equal(tip.本轮生活费,60)
  assert.deepEqual(tip.空闲观察,idle.空闲观察)
  assert.deepEqual(tip.行动人,base.玩家[1])
  assert.equal(tip.经验,base.经验)
  const final=prompt(over,0,finish).data
  assert.deepEqual(final.赛后,over.赛后)
  const log=prompt(result,0,review).data
  assert.equal(log.关键轮次.行.length,6)
  assert.equal(log.关键轮次.行.at(-1)[log.关键轮次.列.indexOf('净资产')],2900)
  for(const data of [tip,prompt(event,0,{chat:true}).data,final,log]) {
    for (const key of ['选项','最近聊天','全桌事件','动态','经营','收到报价']) assert.equal(data[key],undefined,key)
  }
  const roll={...idle,阶段:'roll',空闲观察:{行动人席位:2,冻结时机:['第3席仅剩1次'],磁铁可选目标席位:[4]},
    恶作剧快递:[{持有人席位:2,剩余行动数:1}]}
  const frozen=prompt(roll,0,advise)
  assert.deepEqual(frozen.data.空闲观察,roll.空闲观察)
  assert.match(frozen.system,/冻结/)
  assert.match(frozen.system,/磁铁/)
})

test('the six providers and custom Chat use the same reduced, seat-labelled payload',()=>{
  const {event}=samples()
  const social={task:'play',chat:true,sticker:true,labels:{hello:'问好'}}
  for(const provider of Object.keys(defaults.models)){
    const cfg={...defaults,provider,models:{...defaults.models,custom:'fixture'}}
    const body=requestBody(cfg,JSON.stringify(event),0,social)
    const state=body.input ?? body.contents?.[0].parts[0].text ?? body.messages.at(-1).content
    assert.equal(JSON.parse(state).本次关注,event.本次关注,provider)
    assert.doesNotMatch(state,/最近聊天|全桌事件|地产|选项|经营/)
    assert.match(JSON.stringify(body),/问好/)
  }
})

// v2.1.0 (9abf0df) baseline: requestBody(config, JSON.stringify(snapshot),
// count, social).messages. Measure the two content strings independently.
// Excludes API envelopes, output and reasoning. These are regression budgets,
// not per-match costs or provider billing estimates.
test('synthetic OpenAI and DeepSeek request sizes vs v2.1.0 in UTF-8 bytes',t=>{
  const {base,social,event,idle,over,result}=samples()
  for (const [name,state,count,opts,before,keepBelow] of [
    ['收购',base,2,action,6407,0.50],
    ['收购（无聊天）',{...base,最近聊天:undefined},2,action,4572,0.70],
    ['真人回复',social,0,reply,6370,0.35],
    ['全桌事件',event,0,{chat:true},5238,0.25],
    ['空闲提醒',idle,0,advise,5199,0.50],
    ['赛后感言',over,0,finish,6800,0.25],
    ['复盘',result,0,review,2293,0.75]
  ]) {
    const {bytes,system,data}=prompt(state,count,opts)
    const body=requestBody({...config,provider:'openai'},JSON.stringify(state),count,opts)
    assert.equal(body.instructions,system)
    assert.deepEqual(JSON.parse(body.input),data)
    assert.equal(Buffer.byteLength(body.instructions)+Buffer.byteLength(body.input),bytes)
    t.diagnostic(name+' '+before+' → '+bytes+' bytes')
    assert.ok(bytes<before*keepBelow,name)
  }
})
