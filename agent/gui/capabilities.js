// Shared by the settings form and the transport. A catalog reports availability,
// not which generation parameters an individual model accepts.
export const providerNames = {
  local:'本地策略', openai:'OpenAI', claude:'Claude', gemini:'Gemini',
  mimo:'小米 MiMo', qwen:'千问', deepseek:'DeepSeek', custom:'自定义'
}
export const providers = Object.keys(providerNames).filter(id=>id!=='local')
export const protocolNames = {
  chat:'OpenAI Chat Completions', responses:'OpenAI Responses',
  claude:'Claude Messages', gemini:'Gemini generateContent'
}
export const defaultProtocols = {
  openai:'responses', claude:'claude', gemini:'gemini', mimo:'chat', qwen:'chat', deepseek:'chat', custom:'chat'
}
export const defaultEndpoints = {
  openai:'https://api.openai.com/v1', claude:'https://api.anthropic.com/v1',
  gemini:'https://generativelanguage.googleapis.com/v1beta', mimo:'https://api.xiaomimimo.com/v1',
  qwen:'https://dashscope.aliyuncs.com/compatible-mode/v1', deepseek:'https://api.deepseek.com', custom:''
}
export const suggestedModels = {
  openai:['gpt-5.4-mini','gpt-5.4-nano','gpt-5.5','gpt-6-luna','gpt-6.1-terra','gpt-6.3-astra'],
  claude:['claude-haiku-5-5','claude-sonnet-5-5','claude-opus-5-5','claude-sonnet-4-6','claude-opus-4-6'],
  gemini:['gemini-3.5-flash-lite','gemini-3.6-flash','gemini-3.8-flash','gemini-4-carbon','gemini-4-neon','gemini-4-hydrogen'],
  mimo:['mimo-v2.6-flash','mimo-v2.6-pro','mimo-v2.6-pro-ultraspeed'],
  qwen:['qwen-plus','qwen-flash','qwen3.6-plus','qwen3.8-flash','qwen3.8-max','qwen4-max'],
  deepseek:['deepseek-flash','deepseek-v4-pro'], custom:[]
}

export function normalizeProtocol(provider,protocol) {
  if (!providers.includes(provider)) throw Error('请先选择在线服务商')
  const expected = defaultProtocols[provider]
  if (protocol == null || protocol === '') return expected
  if (typeof protocol !== 'string' || !Object.hasOwn(protocolNames,protocol) ||
      (provider !== 'custom' && protocol !== expected)) throw Error('请检查模型接口协议')
  return protocol
}
function loopback(hostname) {
  return hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)
}
export function normalizeEndpoint(provider,endpoint) {
  if (!providers.includes(provider)) throw Error('请先选择在线服务商')
  if (endpoint == null || endpoint === '') endpoint = defaultEndpoints[provider]
  if (typeof endpoint !== 'string' || !endpoint.trim()) throw Error('请输入 API 根地址')
  const input = endpoint.trim()
  let url
  try { url = new URL(input) } catch {}
  if (!url || input.length > 2048 || !/^https?:\/\/[^/]/i.test(input) || /[\s\\?#@]/.test(input) ||
      url.username || url.password || url.search || url.hash) {
    throw Error('API 根地址格式无效，请勿包含凭据、查询参数或片段')
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname))) {
    throw Error('API 根地址必须使用 HTTPS，仅本机回环地址允许 HTTP')
  }
  return url.href.replace(/\/+$/,'')
}
export function allowsNoKey(provider,endpoint) {
  if (provider !== 'custom') return false
  try { return loopback(new URL(normalizeEndpoint(provider,endpoint)).hostname) } catch { return false }
}
export function validModel(model) {
  return typeof model === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9._:/-]{0,255}$/.test(model) &&
    !model.split('/').some(part=>!part || part==='.' || part==='..')
}

export const levels = { enabled:'开启', minimal:'极低', low:'低', medium:'中', high:'高', xhigh:'很高', max:'最高' }
export function capabilities(provider, model = '', protocol) {
  const base = String(model).toLowerCase().replace(/^models\//,'').replace(/-(?:\d{4}-\d{2}-\d{2}|\d{8})$/,'').replace(/-healthcare$/,'')
  const standard = ['low','medium','high'], extended = [...standard,'xhigh'], full = [...extended,'max']
  const supported = (efforts,off=true,control='effort') => ({efforts,off,kind:'text',control})
  const unknown = {efforts:[],off:false,kind:'unknown'}
  if (provider === 'local') return unknown
  if (/image|realtime|audio|transcribe|tts|embedding|dall-e|whisper|moderation|sora|gpt-live|translate|computer-use|deep-research|^babbage|^davinci|(?:^|[-/])(asr|live|rerank|video|music|speech|banana)(?:-|$)|^(?:imagen|veo|lyria)-/.test(base)) {
    return {efforts:[],off:false,kind:'other'}
  }
  if (provider === 'custom') {
    // Unknown aliases use service defaults unless the player explicitly
    // opts into effort parameters for the selected wire protocol.
    if (protocol === 'claude' || protocol === 'gemini') provider = protocol
    else if (protocol === 'responses') provider = 'openai'
    else if (base.startsWith('mimo-')) provider = 'mimo'
    else if (base.startsWith('deepseek-')) provider = 'deepseek'
    else if (base.startsWith('qwen')) provider = 'qwen'
    else provider = 'openai'
    const detected=capabilities(provider,model,protocol)
    if (detected.kind!=='unknown') return detected
    return {...unknown,efforts:standard,off:protocol!=='gemini',control:'generic'}
  }
  if (provider === 'deepseek') {
    if (/^deepseek-(?:flash|v4-(?:pro|flash|flash-vision-exp))$/.test(base)) return supported(['low','high','max'],true,'deepseek')
    return unknown
  }
  if (provider === 'mimo') {
    if (/^mimo-v2(?:\.6-(?:flash|pro|pro-ultraspeed)|\.5(?:-pro)?|-flash|-pro)$/.test(base)) return supported(['enabled'],true,'mimo')
    return unknown
  }
  if (provider === 'claude') {
    if (/^claude-(?:opus|sonnet)-5-5$|^claude-(?:mythos|fable)-5(?:-[12])?$/.test(base)) return supported(full,false)
    if (/^claude-(?:haiku-5-5|opus-5|sonnet-5|opus-4-[78])$/.test(base)) return supported(full)
    if (/^claude-(?:sonnet|opus)-4-6$/.test(base)) return supported([...standard,'max'])
    if (/^claude-(?:haiku|sonnet|opus)-4-5$/.test(base)) return supported(standard,true,'budget')
    return unknown
  }
  if (provider === 'gemini') {
    if (/^gemini-4-(?:hydrogen|neon)$/.test(base)) return supported(extended,false)
    if (/^gemini-(?:4-carbon|3\.8-flash|3\.1-pro-preview)$/.test(base)) return supported(standard,false)
    if (/^gemini-3(?:-flash-preview|\.[15]-flash-lite(?:-preview)?|\.6-flash)$/.test(base)) return supported(['minimal',...standard],false)
    if (base === 'gemini-3-pro-preview') return supported(['low','high'],false)
    if (/^gemini-2\.5-(?:flash(?:-lite)?|pro)$/.test(base)) return supported(standard,!base.endsWith('-pro'),'budget')
    return unknown
  }
  if (provider === 'qwen') {
    if (/^qwen4-(?:max|35b-a3b)$/.test(base)) return supported(['low','high','xhigh'],true,'qwen')
    if (/^qwen3\.(?:8-(?:max(?:-0902)?|flash|27b)|6-flash)$/.test(base)) return supported(['low','medium','xhigh'],true,'qwen')
    if (/^qwen3\.7-max-preview$|^qwen3\.7-max-2026-05-17$/i.test(model)) return supported(standard,false,'budget')
    if (/^qwen(?:3\.[567])?-(?:plus|flash|plus-latest)$|^qwen3\.7-max$/.test(base)) return supported(standard,true,'budget')
    return unknown
  }
  if (provider !== 'openai') return unknown
  if (/^gpt-6(?:\.\d+)?-astra$|^gpt-6\.[12]-sol$/.test(base)) return supported(full,false)
  if (/^gpt-6(?:\.1)?-(?:terra|luna)$|^gpt-6-sol$|^gpt-5\.6(?:-(?:sol|luna|terra))?$/.test(base)) return supported(full)
  if (/^gpt-5\.[245]-pro$/.test(base)) return supported(['medium','high','xhigh'],false)
  if (/^gpt-5\.[245](?:-(?:mini|nano))?$/.test(base)) return supported(extended)
  if (/^gpt-5\.[23]-codex$/.test(base)) return supported(extended,false)
  if (base === 'gpt-5.1') return supported(standard)
  if (/^gpt-5(?:-mini|-nano)?$/.test(base)) return supported(['minimal',...standard],false)
  if (/^o[134](-mini)?$/.test(base)) return supported(standard,false)
  if (/^gpt-4/.test(base)) return supported([],false)
  return unknown
}

export function effortFor(provider,model,effort,protocol) {
  const caps = capabilities(provider,model,protocol)
  if (!effort || effort === 'auto') return 'auto'
  if (effort === 'none' ? caps.off : caps.efforts.includes(effort)) return effort
  throw Error('该模型不支持所选思考强度，请更换档位或使用模型默认值')
}
