import { allowsNoKey, capabilities, effortFor, normalizeEndpoint, normalizeProtocol, validModel } from './gui/capabilities.js'

function connection(provider,key,endpoint,protocol) {
  const base = normalizeEndpoint(provider,endpoint)
  const wire = normalizeProtocol(provider,protocol)
  if (!(allowsNoKey(provider,base) && !key) && (typeof key !== 'string' || !/^[!-~]{1,4096}$/.test(key))) {
    throw Error('请先输入 API 密钥')
  }
  if (key?.length >= 6 && base.includes(key)) throw Error('请勿在 API 根地址中填写密钥')
  const headers = {}
  if (wire === 'claude') headers['anthropic-version'] = provider === 'custom' ? '2023-06-01' : '2026-10-21'
  if (key) {
    if (wire === 'claude') headers['x-api-key'] = key
    else if (wire === 'gemini') headers['x-goog-api-key'] = key
    else if (provider === 'mimo') headers['api-key'] = key
    else headers.Authorization = 'Bearer '+key
  }
  return {base,wire,headers}
}

function apiError(status,usage) {
  const hint = {400:'请检查模型名、思考强度及结构化输出支持',401:'请检查 API 密钥',402:'余额不足',403:'无访问权限',404:'请检查模型和 API 根地址',429:'限流或额度不足'}
  if (!Number.isInteger(status)) return Object.assign(Error('模型请求失败'),{usage})
  return Object.assign(Error('模型服务 '+status+' · '+(hint[status] || '请求失败')), {status,usage})
}

async function send(transport,url,headers,signal,body) {
  let response, data
  try {
    signal.throwIfAborted()
    response = await transport(url,{
      method:body ? 'POST' : 'GET', redirect:'error', signal, headers,
      ...(body && {body:JSON.stringify(body)})
    })
    data = await response.json()
    signal.throwIfAborted()
  } catch {
    // Never propagate arbitrary network errors, response bodies or URLs into the UI.
    if (signal.aborted) throw Object.assign(Error(body ? '模型响应超时' : '获取模型列表超时'),
      {usage:tokenUsage(data?.usage ?? data?.usageMetadata)})
    if (response && !response.ok) throw apiError(response.status,null)
    if (response) throw Error('模型服务没有返回有效 JSON')
    throw Error(body ? '无法连接模型服务' : '无法获取模型列表，可手动输入模型名')
  }
  if (!response.ok) throw apiError(response.status, tokenUsage(data?.usage ?? data?.usageMetadata))
  return data
}

export async function listModels(provider,key,options={},transport=fetch) {
  if (typeof options === 'function') { transport = options; options = {} }
  const {base,wire,headers} = connection(provider,key,options.endpoint,options.protocol)
  const signal = AbortSignal.timeout(14000)
  const ids = new Set(), cursors = new Set()
  const url = new URL(base+'/models')
  const gemini = wire === 'gemini'
  if (gemini) url.searchParams.set('pageSize','1000')
  if (wire === 'claude') url.searchParams.set('limit','1000')
  while (true) {
    const data = await send(transport,url.href,headers,signal)
    const models = gemini ? data?.models : data?.data
    if (!Array.isArray(models)) throw Error('服务商没有返回模型列表')
    for (const item of models) {
      const id = gemini && typeof item?.name === 'string' ? item.name.replace(/^models\//,'') : item?.id
      if (validModel(id) && (!key || !id.includes(key))) ids.add(id)
    }
    const next = gemini ? data.nextPageToken : wire === 'claude' && data.has_more ? data.last_id : ''
    if (!next) break
    if (typeof next !== 'string' || next.length > 4096 || (key && next.includes(key)) ||
        cursors.has(next) || cursors.size >= 19) throw Error('模型列表分页异常，请手动输入模型名')
    cursors.add(next)
    url.searchParams.set(gemini ? 'pageToken' : 'after_id',next)
  }
  return [...ids].sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))
}

export function tokenUsage(u) {
  const valid = n => Number.isSafeInteger(n) && n >= 0
  const count = n => valid(n) ? n : 0
  const input = u?.input_tokens ?? u?.prompt_tokens ?? u?.promptTokenCount
  // A Gemini response stopped during thinking can omit the zero candidate count.
  const thoughtsOnly = valid(u?.thoughtsTokenCount) && u.totalTokenCount === input + u.thoughtsTokenCount
  const output = u?.output_tokens ?? u?.completion_tokens ?? u?.candidatesTokenCount ?? (thoughtsOnly ? 0 : undefined)
  if (!valid(input) || !valid(output)) return null
  const cached = u.input_tokens_details?.cached_tokens ?? u.prompt_tokens_details?.cached_tokens ??
    u.prompt_cache_hit_tokens ?? u.cache_read_input_tokens ?? u.cachedContentTokenCount
  const reasoning = u.output_tokens_details?.reasoning_tokens ?? u.completion_tokens_details?.reasoning_tokens ?? u.thoughtsTokenCount
  // Claude excludes cache writes/reads from input. Gemini reports thoughts separately
  // from candidate tokens. Other APIs already include these subtotals.
  const allInput = input + count(u.cache_creation_input_tokens) + count(u.cache_read_input_tokens)
  const allOutput = output + count(u.thoughtsTokenCount)
  const total = u.total_tokens ?? u.totalTokenCount
  return {input:allInput, output:allOutput, total:valid(total) ? total : allInput+allOutput,
    cached:count(cached), reasoning:count(reasoning)}
}

function chatThinking(caps,effort) {
  if (effort === 'auto') return {}
  const on = effort !== 'none'
  if (caps.control === 'deepseek' || caps.control === 'mimo') {
    return {thinking:{type:on?'enabled':'disabled'},
      ...(on && caps.control === 'deepseek' && {reasoning_effort:effort})}
  }
  if (caps.control === 'qwen' || caps.control === 'budget') {
    return {enable_thinking:on, ...(on && (caps.control === 'qwen'
      ? {reasoning_effort:effort} : {thinking_budget:budget[effort]}))}
  }
  return {reasoning_effort:effort}
}

// These are application presets for budget-based models, not native effort names.
const budget = {low:1024,medium:2048,high:3072}

export function generationBody(config,model,effort,instructions,state,schema,name) {
  const {provider} = config
  const wire = normalizeProtocol(provider,config.protocols?.[provider])
  if (!validModel(model)) throw Error('请输入有效模型名')
  const caps = capabilities(provider,model,wire)
  if (caps.kind === 'other') throw Error('请选择支持文本决策的模型')
  effort = effortFor(provider,model,effort,wire)
  const explicit = effort !== 'auto', on = effort !== 'none'
  const limit = on && (caps.efforts.length || caps.kind === 'unknown') ? 4096 : name === 'review' ? 1024 : 512
  const user = {role:'user',content:state}
  if (wire === 'responses') return {
    model, instructions, input:state, store:false, max_output_tokens:limit,
    ...(explicit && {reasoning:{effort}}),
    text:{format:{type:'json_schema',name,strict:true,schema}}
  }
  if (wire === 'claude') {
    const output = {}
    if (caps.kind === 'text') output.format = {type:'json_schema',schema}
    const body = {model,system:instructions,messages:[user],max_tokens:limit}
    if (explicit) {
      if (!on) body.thinking = {type:'disabled'}
      else if (caps.control === 'budget') body.thinking = {type:'enabled',budget_tokens:budget[effort]}
      else {
        body.thinking = {type:'adaptive'}
        output.effort = effort
      }
    }
    if (Object.keys(output).length) body.output_config = output
    return body
  }
  if (wire === 'gemini') {
    const generationConfig = {responseMimeType:'application/json',responseJsonSchema:schema,maxOutputTokens:limit}
    if (explicit) generationConfig.thinkingConfig = caps.control === 'budget'
      ? {thinkingBudget:on ? budget[effort] : 0} : {thinkingLevel:effort.toUpperCase()}
    return {systemInstruction:{parts:[{text:instructions}]},contents:[{role:'user',parts:[{text:state}]}],generationConfig}
  }
  // Several Qwen versions reject response_format in thinking mode. Generic
  // compatible servers may support only plain Chat, so also constrain via prompt.
  const jsonMode = provider === 'deepseek' || provider === 'mimo' ||
    (provider === 'qwen' && (!on || /^qwen(?:4-(?:max|35b-a3b)|3\.7-(?:max|plus|flash)|3\.8-(?:max|flash))/i.test(model) ||
      (!explicit && /^qwen-(?:plus|flash)/i.test(model))))
  const completionLimit = provider === 'mimo' || (provider === 'custom' && ['mimo','effort'].includes(caps.control))
  return {
    model, messages:[{role:'system',content:instructions},user], stream:false,
    [completionLimit ? 'max_completion_tokens' : 'max_tokens']:limit,
    ...(jsonMode && {response_format:{type:'json_object'}}),
    ...chatThinking(caps,effort)
  }
}

export async function generate(config,key,body,signal,transport) {
  const {provider} = config
  const {base,wire,headers} = connection(provider,key,config.endpoints?.[provider],config.protocols?.[provider])
  const model = config.models[provider]
  if (key?.length >= 6 && model.includes(key)) throw Error('请勿在模型名中填写密钥')
  const path = wire === 'gemini' ? 'models/'+encodeURIComponent(model.replace(/^models\//,''))+':generateContent'
    : {chat:'chat/completions',responses:'responses',claude:'messages'}[wire]
  const timeout = AbortSignal.timeout(60000)
  const deadline = signal ? AbortSignal.any([signal,timeout]) : timeout
  const data = await send(transport,base+'/'+path,{'Content-Type':'application/json',...headers},deadline,body)
  const usage = tokenUsage(data?.usage ?? data?.usageMetadata)
  let raw
  if (wire === 'responses') {
    if (Array.isArray(data?.output) && (!data.status || data.status === 'completed')) {
      const parts = data.output.findLast(o=>o?.type === 'message')?.content
      if (Array.isArray(parts)) raw = parts.find(t=>t?.type === 'output_text')?.text
    }
  } else if (wire === 'claude') {
    if (Array.isArray(data?.content) && (!data.stop_reason || data.stop_reason === 'end_turn')) {
      raw = data.content.filter(p=>p?.type === 'text' && typeof p.text === 'string').map(p=>p.text).join('')
    }
  } else if (wire === 'gemini') {
    const candidate = data?.candidates?.[0], parts = candidate?.content?.parts
    if (Array.isArray(parts) && (!candidate.finishReason || candidate.finishReason === 'STOP')) {
      raw = parts.filter(p=>typeof p?.text === 'string' && !p.thought).map(p=>p.text).join('')
    }
  } else {
    const choice = data?.choices?.[0]
    if (!choice?.finish_reason || choice.finish_reason === 'stop') raw = choice?.message?.content
  }
  return {raw,usage}
}
