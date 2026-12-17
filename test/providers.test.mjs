import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { decide, defaults, emptyUsage, listModels, metered, requestBody, tokenUsage } from '../agent/model.mjs'
import { allowsNoKey, capabilities, normalizeEndpoint, normalizeProtocol, providers, suggestedModels, validModel } from '../agent/gui/capabilities.js'

const key = 'mock-provider-token'
const state = '{"选项":[{"choice":1,"label":"掷骰"}]}'
const turn = {choice:1,text:'轮到我啦',sticker:'',reason:'只有掷骰可选。'}
const review = {turningPoint:'第2轮落后。',strategy:'保留现金。',improvement:'多比较路线。',lesson:'落后时考虑追赶。'}
const config = (provider, model=defaults.models[provider], effort=defaults.efforts[provider], protocol=defaults.protocols[provider]) => ({
  ...defaults, provider, models:{[provider]:model}, efforts:{[provider]:effort}, protocols:{[provider]:protocol},
  endpoints:{[provider]:provider === 'custom' ? 'https://gateway.invalid/v1/' : defaults.endpoints[provider]}
})
const body = (...args) => requestBody(config(...args),state,1,{})
const call = (cfg,transport,secret=key,signal) => decide(cfg,secret,state,1,{chat:true},signal,transport)
const routes = {
  openai:['https://api.openai.com/v1','responses','Authorization'],
  claude:['https://api.anthropic.com/v1','messages','x-api-key'],
  gemini:['https://generativelanguage.googleapis.com/v1beta','models/gemini-3.5-flash-lite:generateContent','x-goog-api-key'],
  mimo:['https://api.xiaomimimo.com/v1','chat/completions','api-key'],
  qwen:['https://dashscope.aliyuncs.com/compatible-mode/v1','chat/completions','Authorization'],
  deepseek:['https://api.deepseek.com','chat/completions','Authorization']
}
function answer(wire,result) {
  const text = JSON.stringify(result)
  if (wire === 'responses') return {
    output:[{type:'message',content:[{type:'output_text',text}]}],status:'completed',
    usage:{input_tokens:30,output_tokens:10,output_tokens_details:{reasoning_tokens:2}}
  }
  if (wire === 'claude') return {
    content:[{type:'thinking',thinking:'private'},{type:'text',text}],stop_reason:'end_turn',
    usage:{input_tokens:5,cache_creation_input_tokens:10,cache_read_input_tokens:15,output_tokens:10}
  }
  if (wire === 'gemini') return {
    candidates:[{content:{parts:[{thought:true,text:'private'},{text}]},finishReason:'STOP'}],
    usageMetadata:{promptTokenCount:30,cachedContentTokenCount:15,candidatesTokenCount:8,thoughtsTokenCount:2,totalTokenCount:40}
  }
  return {choices:[{message:{content:text,reasoning_content:'private'},finish_reason:'stop'}],
    usage:{prompt_tokens:30,completion_tokens:10,prompt_cache_hit_tokens:15,completion_tokens_details:{reasoning_tokens:2}}}
}

test('local stays offline and advertised presets all have known capabilities',()=>{
  assert.equal(defaults.provider,'local')
  assert.throws(()=>requestBody(defaults,state,1,{}),/在线服务商/)
  for (const provider of providers) for (const model of suggestedModels[provider]) {
    assert.equal(capabilities(provider,model).kind,'text',model)
    assert.doesNotThrow(()=>body(provider,model))
  }
})
for (const [provider,[base,path,header]] of Object.entries(routes)) {
  test(provider+' list, action, idle suggestion and private review',async()=>{
    const cfg = config(provider), wire = defaults.protocols[provider], model = cfg.models[provider]
    const requests = []
    let expected
    const transport = async (url,options)=>{
      requests.push({url,...options})
      if (options.method === 'GET') {
        const ids = [model,model,key,'../escape','invalid name']
        return Response.json(wire==='gemini'?{models:ids.map(id=>({name:'models/'+id}))}:{data:ids.map(id=>({id}))})
      }
      return Response.json(answer(wire,expected))
    }
    assert.deepEqual(await listModels(provider,key,transport),[model])
    expected = turn
    const {usage,...move} = await call(cfg,transport)
    assert.deepEqual(move,turn)
    assert.deepEqual(usage,{input:30,output:10,total:40,cached:provider==='openai'?0:15,reasoning:provider==='claude'?0:2})
    expected = {...turn,choice:0}
    const idle = await decide(cfg,key,state,0,{task:'idle',chat:false},undefined,transport)
    assert.equal(idle.choice,0)
    assert.equal(idle.text,'')
    expected = review
    const report = await decide(cfg,key,state,0,{task:'review'},undefined,transport)
    assert.deepEqual(report.review,review)
    assert.equal(requests.length,4)
    for (const [n,req] of requests.entries()) {
      assert.equal(req.url.split('?')[0],base+'/'+(n ? path : 'models'))
      assert.equal(req.method,n ? 'POST' : 'GET')
      assert.equal(req.redirect,'error')
      assert.ok(req.signal instanceof AbortSignal)
      assert.equal(req.headers[header],(header==='Authorization'?'Bearer ':'')+key)
      if (provider==='claude') assert.ok(req.headers['anthropic-version'])
      assert.ok(!req.url.includes(key))
      if (n) {
        assert.ok(!req.body.includes(key))
        const payload = JSON.parse(req.body)
        assert.notEqual(payload.stream,true)
        assert.equal(payload.input ?? payload.messages?.at(-1).content ?? payload.contents[0].parts[0].text,state)
        assert.match(req.body,n===3 ? /turningPoint/ : n===2 ? /正在等待/ : /choice/)
      }
    }
  })
}

test('reasoning switches and levels are validated against the actual wire protocol',()=>{
  assert.equal(body('openai').reasoning,undefined)
  assert.equal(body('openai','gpt-5.4-mini','none').reasoning.effort,'none')
  assert.equal(body('openai','gpt-6.3-astra','max').reasoning.effort,'max')
  assert.throws(()=>body('openai','gpt-6.3-astra','none'),/档位/)
  const adaptive = body('claude','claude-sonnet-4-6','max')
  assert.deepEqual(adaptive.thinking,{type:'adaptive'})
  assert.equal(adaptive.output_config.effort,'max')
  assert.equal(adaptive.output_config.format.type,'json_schema')
  assert.equal(body('claude','claude-haiku-5-5','none').thinking.type,'disabled')
  assert.throws(()=>body('claude','claude-sonnet-5-5','none'),/档位/)
  assert.equal(body('claude','claude-haiku-4-5-20251001','low').thinking.budget_tokens,1024)
  assert.equal(body('gemini','gemini-2.5-flash','none').generationConfig.thinkingConfig.thinkingBudget,0)
  assert.equal(body('gemini','gemini-3.5-flash-lite','minimal').generationConfig.thinkingConfig.thinkingLevel,'MINIMAL')
  assert.throws(()=>body('gemini','gemini-3.8-flash','minimal'),/档位/)
  assert.equal(body('mimo','mimo-v2.6-flash','enabled').thinking.type,'enabled')
  assert.equal(body('mimo','mimo-v2.6-pro','none').thinking.type,'disabled')
  assert.throws(()=>body('mimo','mimo-v2.6-pro','high'),/档位/)
  assert.equal(body('deepseek').thinking.type,'disabled')
  assert.equal(body('deepseek','deepseek-v4-pro','low').reasoning_effort,'low')
  assert.throws(()=>body('deepseek','deepseek-v4-pro','medium'),/档位/)
  const thinking = body('qwen','qwen3.6-plus','medium')
  assert.equal(thinking.enable_thinking,true)
  assert.equal(thinking.thinking_budget,2048)
  assert.equal(thinking.response_format,undefined)
  assert.equal(body('qwen','qwen3.6-plus','none').response_format.type,'json_object')
  const q4 = body('qwen','qwen4-max','xhigh')
  assert.equal(q4.reasoning_effort,'xhigh')
  assert.equal(q4.thinking_budget,undefined)
  assert.equal(body('custom','some-model','low').reasoning_effort,'low')
  assert.equal(body('custom','some-model','auto').reasoning_effort,undefined)
  assert.throws(()=>body('openai','unknown-model','low'),/档位/)
  assert.throws(()=>body('mimo','mimo-v2.5-tts'),/文本/)
})

test('custom servers accept manual model IDs and preserve their API prefix for all protocols',async()=>{
  for (const [protocol,path] of Object.entries({
    chat:'chat/completions',responses:'responses',claude:'messages',gemini:'models/alias:generateContent'
  })) {
    const model = protocol==='chat' ? 'organization/engine:7b' : 'alias'
    const cfg = config('custom',model,'auto',protocol)
    let request
    const result=await call(cfg,async(url,options)=>{
      request={url,...options}
      return Response.json(answer(protocol,turn))
    })
    assert.equal(result.choice,1)
    assert.equal(request.url,'https://gateway.invalid/v1/'+path)
    const payload=JSON.parse(request.body)
    assert.equal(payload.thinking ?? payload.reasoning ?? payload.generationConfig?.thinkingConfig,undefined)
    assert.notEqual(payload.stream,true)
    if (protocol==='chat') {
      assert.equal(payload.model,model)
      assert.equal(payload.response_format,undefined)
    }
  }
})

test('catalog pagination keeps the same endpoint and stops on a repeated cursor',async()=>{
  for (const [provider,param] of [['gemini','pageToken'],['claude','after_id']]) {
    const requests=[]
    const options={endpoint:'https://catalog.invalid/api'}
    const ids=await listModels(provider,key,options,async url=>{
      requests.push(new URL(url))
      const id='id'+requests.length
      const more=requests.length===1
      return Response.json(provider==='gemini'
        ? {models:[{name:'models/'+id}],nextPageToken:more?'p&2':null}
        : {data:[{id}],has_more:more,last_id:'p&2'})
    })
    assert.deepEqual(ids,['id2','id1'])
    assert.equal(requests[1].pathname,'/api/models')
    assert.equal(requests[1].searchParams.get(param),'p&2')
  }
  await assert.rejects(listModels('gemini',key,async()=>Response.json({models:[],nextPageToken:'p'})),/分页/)
})

test('custom loopback mock exercises actual fetch, no key, non-streaming JSON and redirect rejection',async t=>{
  const requests=[]
  const server=createServer(async(req,res)=>{
    let content=''
    for await (const chunk of req) content+=chunk
    requests.push({url:req.url,headers:req.headers,content})
    if (req.url.startsWith('/redirect')) {
      res.writeHead(307,{Location:'/forbidden'})
      res.end()
    } else if (req.url==='/api/models') res.end(JSON.stringify({data:[{id:'manual:1'}]}))
    else res.end(JSON.stringify(answer('chat',turn)))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const root='http://127.0.0.1:'+server.address().port
  const cfg=config('custom','manual:1')
  cfg.endpoints.custom=root+'/api/'
  assert.deepEqual(await listModels('custom','',{endpoint:cfg.endpoints.custom}),['manual:1'])
  const result=await call(cfg,fetch,'')
  assert.equal(result.text,turn.text)
  assert.equal(requests[1].headers.authorization,undefined)
  assert.equal(JSON.parse(requests[1].content).stream,false)
  cfg.endpoints.custom=root+'/redirect'
  await assert.rejects(call(cfg,fetch),/无法连接/)
  await assert.rejects(listModels('custom',key,{endpoint:cfg.endpoints.custom}),/无法获取/)
  assert.deepEqual(requests.map(r=>r.url),['/api/models','/api/chat/completions','/redirect/chat/completions','/redirect/models'])
})

test('invalid addresses, protocol mismatch and unrelated credentials cannot reach transport',async()=>{
  for (const host of ['localhost','127.0.0.1','[::1]']) assert.equal(allowsNoKey('custom','http://'+host+':1234/v1'),true)
  for (const value of ['http://external.invalid','http://127.0.0.1.evil.invalid','ftp://localhost','',
    'https://user:password@demo.invalid','https://demo.invalid?token=test','https://demo.invalid/#key','https://demo.invalid\\bad']) {
    assert.throws(()=>normalizeEndpoint('custom',value))
    assert.equal(allowsNoKey('custom',value),false)
  }
  assert.throws(()=>normalizeProtocol('openai','claude'))
  assert.throws(()=>normalizeProtocol('custom','__proto__'))
  for (const id of ['../engine','a/../../b','./x','a?query','a%2fb']) assert.equal(validModel(id),false)
  let called=false
  const transport=async()=>{called=true}
  await assert.rejects(call(config('custom','alias'),transport,''),/密钥/)
  await assert.rejects(listModels('openai','inva\nlid',transport),/密钥/)
  await assert.rejects(call(config('openai'),transport,key,AbortSignal.abort()),/超时/)
  assert.equal(called,false)
})

test('usage survives truncation, HTTP errors and invalid reviews without leaking server messages',async()=>{
  const counter=emptyUsage()
  const cfg=config('deepseek')
  const run=transport=>metered([counter],{},()=>call(cfg,transport))
  const truncated=answer('chat',turn)
  truncated.choices[0].finish_reason='length'
  await assert.rejects(run(async()=>Response.json(truncated)),/有效选项/)
  await assert.rejects(run(async()=>Response.json({error:key,usage:truncated.usage},{status:429})),e=>
    e.status===429 && !e.message.includes(key) && e.usage.total===40)
  await assert.rejects(run(async()=>{throw Error(key)}),e=>!e.message.includes(key))
  assert.equal(counter.total,80)
  assert.equal(counter.calls,3)
  assert.equal(counter.pending,0)
  assert.equal(counter.unknown,1)
  assert.equal(tokenUsage({input_tokens:1}),null)
  await assert.rejects(decide(cfg,key,state,0,{task:'review'},undefined,async()=>Response.json(answer('chat',{...review,lesson:key}))),
    e=>!e.message.includes(key) && e.usage.total===40)
})

test('truncated Gemini answers can still report thought usage without a candidate',async()=>{
  const cfg=config('gemini')
  const stats={promptTokenCount:9,thoughtsTokenCount:21,totalTokenCount:30}
  const response=answer('gemini',turn)
  response.usageMetadata=stats
  response.candidates[0].finishReason='MAX_TOKENS'
  await assert.rejects(call(cfg,async()=>Response.json(response)),e=>e.usage?.total===30 && e.usage.output===21)
})
