import { modeTitle, modes } from './rules.js'
import { capabilities, levels, providers, providerNames, suggestedModels, defaultEndpoints, defaultProtocols,
  protocolNames, normalizeEndpoint, allowsNoKey } from './capabilities.js'
import { setupUpdates } from './updates.js'
import { fullBody, picture, miniature, pose, fallbackImage } from './art.js'
const $ = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon = name => '<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>'
document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement) fallbackImage(e.target) }, true)
for (const img of document.images) if (img.complete && !img.naturalWidth) fallbackImage(img)
const btn = (op,title,value='',cls='') => '<button type="button" class="'+cls+'" data-op="'+op+'" data-value="'+esc(value)+'">'+esc(title)+'</button>'
const time = at => new Date(at).toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'})
const phase = {lobby:'准备中',paused:'已暂停',playing:'进行中',opening:'选择天赋与骰子',order:'开局排序',roll:'准备掷骰',ballot:'全员投票',
  moving:'移动中',path:'选择路线',chance:'机遇卡',chanceChoice:'机遇选择',challenge:'挑战卡',prize:'挑战奖励',buy:'买地',buyout:'收购',
  upgrade:'升级',shop:'商店',auction:'拍卖',defense:'防御',jailed:'停留',result:'事件结算',over:'已结算'}
const styles = [
  '重视现金流，保留至少 600 金币。优先集齐同城第三块地，再升级高租金地块。说话礼貌简短。',
  '前期大胆买地，争取连成街区。看准机会竞拍和收购，优先压制资产第一名。落后时敢走挑战路线。语气自信。',
  '喜欢挑战和稀奇道具，有机会就制造反转。赢了夸夸对手，失误就自嘲。用轻松幽默的短句，不刷屏。'
]
let state, dirty = false, toastTimer, closed = false, loading = false, lastList = 0
let listMode = 'hall', listKey, requestNo = 0
let tab = 'main'
const invoke = (op,args={}) => window.friends.invoke(op,{tab,...args})
const appUpdates = setupUpdates(() => state?.tabs.some(t => t.code || t.resident || t.active))
const drafts = new Map()
let editSeat = 0
const lock = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="2.5" y="6" width="11" height="9" rx="2" fill="currentColor"/></svg>'
function demoBody(i) {
  return pose(i,'signature')+'<span><small>招牌动作 · 仅预览</small><b>'+esc(state.pieces[i])+'　'+esc(state.signatures[i])+'</b></span>'
}
function previewPiece(e) {
  const tile=e.target.closest('.pieces button')
  const area=tile?.parentElement.previousElementSibling
  if (!area?.classList.contains('pose-demo') || tile.dataset.value===area.dataset.piece) return
  area.dataset.piece=tile.dataset.value
  area.innerHTML=demoBody(Number(tile.dataset.value))
}
document.addEventListener('pointerover',previewPiece)
document.addEventListener('focusin',previewPiece)
function pieceGrid(selected,room) {
  const cards = state.pieces.map((name,i)=>{
    const taken=room?.players.find(p=>p.piece===i)
    const own=selected===i
    const label=esc(name+' · '+state.signatures[i]+(own?' · 已选':taken?' · '+taken.name+' 已占用':''))
    const badge=own?'<i aria-hidden="true">✓</i>':taken?'<i>'+lock+'</i>':''
    return '<button type="button" data-op="'+(room?'piece':'prefer')+'" data-value="'+i+'" aria-label="'+label+'" title="'+label+
      '" aria-pressed="'+own+'"'+(own?' class="chosen"':taken?' class="taken" disabled':'')+'>'+miniature(i)+'<span>'+esc(name)+'</span>'+badge+'</button>'
  })
  const i=state.pieces[selected]?selected:0
  const demo='<div class="pose-demo" data-piece="'+i+'">'+demoBody(i)+'</div>'
  return demo+'<div class="pieces" role="group" aria-label="棋子盒">'+cards.join('')+'</div>'
}
function pickPreference(value) {
  $('agentPieces').close()
  $('preferredPiece').value=String(value)
  $('preferredPiece').dispatchEvent(new Event('change'))
}
$('openPieces').onclick=()=>{
  update('pieceGrid',pieceGrid(state.config.preferredPiece))
  $('agentPieces').showModal()
  const selected=$('pieceGrid').querySelector('.chosen') || $('pieceGrid').querySelector('button')
  selected?.focus()
}
$('closePieces').onclick=()=>$('agentPieces').close()
$('autoPiece').onclick=()=>pickPreference(-1)
document.addEventListener('keydown',e=>{
  const item=e.target.closest('.pieces button')
  if (!item) return
  const step={ArrowDown:6,ArrowUp:-6,ArrowLeft:-1,ArrowRight:1}[e.key]
  if (!step) return
  e.preventDefault()
  const buttons=[...item.parentElement.children]
  for(let i=buttons.indexOf(item)+step;i>=0 && i<buttons.length;i+=step) {
    if(!buttons[i].disabled) { buttons[i].focus(); break }
  }
})
const rates = ['chatRate','stickerRate','adviceRate']
const liveFields = [...rates,'idleSeconds','scanSeconds','preferredPiece']
const pending = new Map()
let tuning = Promise.resolve()
const rateText = value => Number(value) ? value+'%' : '关闭'
function showRate(id) {
  const field = $(id)
  const paused = id==='adviceRate' && Number(field.value)>0 && $('idleSeconds').value==='0'
  if (id==='adviceRate') $('advicePaused').hidden = !paused
  $(id.replace('Rate','Value')).textContent = rateText(field.value)
  field.setAttribute('aria-valuetext',rateText(field.value)+(paused?'，空闲观察已关闭':''))
  field.style.setProperty('--fill',field.value+'%')
}
$('editIdle').onclick = ()=>{
  $('timing').open=true
  $('idleSeconds').focus()
  $('idleSeconds').select()
}
function renderTabs() {
  $('controls').hidden = false
  update('tabs',state.tabs.map(t=>{
    const activity = t.connection==='reconnecting'?'重连中':t.connection==='expired'?'需重登':t.phase==='over'?'赛后':t.active?'接管中':t.paused?'手动':t.resident?'常驻中':t.connection==='online'?'在线':'未登录'
    const account = state.accounts.find(a=>a.id===t.selected)
    return '<button data-tab="'+esc(t.id)+'" aria-pressed="'+(tab===t.id)+'" title="'+esc(t.label)+'">'+
      (account ? picture(account.avatar) : icon('account'))+'<span><b>'+esc(t.label)+'</b><small>'+
      (t.code ? esc(t.code)+' · ':'')+activity+'</small></span></button>'
  }).join(''))
  $('addTab').disabled = state.tabs.length >= 3
  $('addTab').title = $('addTab').disabled ? '最多 3 个标签' : '添加玩家标签'
  $('addTab').setAttribute('aria-label',$('addTab').title)
  $('closeTab').hidden = tab==='main'
  $('closeTab').disabled = !!state.room || state.resident.enabled
  $('closeTab').title = $('closeTab').disabled ? '关闭常驻并离房后可删除标签' : '删除当前标签'
  const preferred=state.config.preferredPiece
  const unsupported=preferred>=state.pieces.length
  update('preferredPiece','<option value="-1">自动选择</option>'+state.pieces.map((name,i)=>'<option value="'+i+'">'+esc(name)+'</option>').join('')+
    (unsupported?'<option value="'+esc(preferred)+'" disabled>本服自动选择</option>':''))
  update('openPieces',picture(unsupported?-1:preferred))
  $('pieceLabel').textContent=state.room?'下局首选':'首选棋子'
  const r = state.resident
  $('resident').checked = r.enabled
  $('resident').disabled = !r.enabled && (state.connection!=='online' || !!state.room)
  $('resident').title = $('resident').disabled ? '请登录后在大厅开启常驻' : '自动选房并接管'
  $('residentHint').classList.toggle('on',r.enabled)
  $('residentHint').textContent = r.enabled ? r.message+(r.nextMs?' · '+Math.ceil(r.nextMs/1000)+' 秒后再扫描':'')+'。关闭常驻不会中断当前接管。' :
    '常驻 AI 会自动选房并接管，在线模型按用量计费。'
  $('residentHall').hidden = !r.enabled
  $('residentHall').textContent = r.enabled ? r.message+'。关闭常驻后可手动选房。' : ''
  for (const id of liveFields) {
    if (!pending.has(id) && document.activeElement!==$(id)) $(id).value=state.config[id]
  }
  rates.forEach(showRate)
  $('preferredPiece').title = unsupported?'本服暂不支持该角色，保留此前的首选设置':'入房时优先使用'
}
// Coalesce pointer motion while dragging. Release, keyboard changes and tab
// switches flush immediately, and an older reply cannot overwrite a newer edit.
function tune(id) {
  const field=$(id), value=Number(field.value), target=tab
  clearTimeout(pending.get(id)?.timer)
  if (!field.value || !field.checkValidity()) {
    pending.delete(id)
    notice('请填写有效范围内的整数')
    field.value=state.config[id]
    return
  }
  if (id==='idleSeconds') showRate('adviceRate')
  const item={}
  pending.set(id,item)
  tuning=tuning.then(async()=>{
    if (pending.get(id)!==item) return
    const config=await invoke('tune',{tab:target,[id]:value})
    if (tab===target) state.config[id]=config[id]
  }).catch(e=>{
    if (pending.get(id)===item && tab===target) {
      field.value=state.config[id]
      if (rates.includes(id)) showRate(id)
      if (id==='idleSeconds') showRate('adviceRate')
      notice(e.message)
    }
  }).finally(()=>{ if (pending.get(id)===item) pending.delete(id) })
}
for (const id of rates) {
  $(id).oninput=()=>{
    showRate(id)
    clearTimeout(pending.get(id)?.timer)
    pending.set(id,{timer:setTimeout(()=>tune(id),120)})
  }
}
for (const id of liveFields) $(id).onchange=()=>tune(id)
function flushTuning() {
  for (const [id,item] of pending) if (item.timer) tune(id)
  return tuning
}
$('resident').onchange = ()=>{
  const enabled = $('resident').checked
  if (loading) { $('resident').checked=state.resident.enabled; return }
  run(async()=>{
    try {
      await flushTuning()
      if (dirty && enabled) await save()
      await operation('resident',{enabled})
    } finally { $('resident').checked=state.resident.enabled }
  })
}
async function changeTab(id,remove=false) {
  if (id===tab) return
  editSeat=0
  document.activeElement?.blur()
  await flushTuning()
  if (dirty && !remove) drafts.set(tab,{
    ...connectionParams(),model:$('model').value,thinking:$('thinking').value,effort:$('effort').value,
    prompt:$('prompt').value,reaction:$('reaction').value,readChat:$('readChat').checked
  })
  if ($('key').value && !remove) notice('已清空未保存的密钥，返回原标签后请重新输入。')
  if (remove) drafts.delete(tab)
  tab=id
  resetLogin()
  dirty=false
  requestNo++
  catalogRequest++
  catalogs.clear()
  listKey=null
  shownRecord=fetchedRecord=null
  $('journal').open=false
  $('context').open=false
  $('records').value=''
  for(const field of ['password','name','key','code','text']) $(field).value=''
  for(const field of ['accounts','rooms','notes','snapshot','invites','summary','events','chats']) update(field,'')
  await refresh(true)
  const draft=drafts.get(tab)
  if (draft && !state.agent.active && !state.resident.enabled) {
    $('provider').value=draft.provider
    modelFields(false)
    $('endpoint').value=draft.endpoint
    $('protocol').value=draft.protocol
    renderKey()
    $('model').value=draft.model
    renderModels()
    renderEffort()
    $('thinking').value=draft.thinking
    renderEffort(true)
    if (draft.effort) $('effort').value=draft.effort
    for(const name of ['prompt','reaction']) $(name).value=draft[name]
    $('readChat').checked=draft.readChat
    dirty=true
    privacy()
  }
}
async function loadJournal() {
  if (!$('journal').open || !state.selected) return
  const ticket=tab
  try {
    const data=await invoke('journal')
    if (tab!==ticket) return
    const diff = data.server && data.server!==data.version
    update('notes','<p>百科 '+esc(data.entries)+' 条 · '+esc(data.edition)+' '+esc(data.version)+'</p>'+
      (diff?'<p class="warn">游戏服为 '+esc(data.server)+'，部分说明可能有变化，以游戏服结算为准。</p>':'')+
      (data.review?'<h4>最近复盘 · '+esc(data.review.code)+'</h4><pre>'+esc(data.review.text)+'</pre><h4>对局经验</h4>':'')+
      '<pre>'+esc(data.notes || '在这个账号完成对局后，这里会出现近期经验。')+'</pre>'+
      btn('open_journal','打开复盘目录','','compact')+'<p><small>'+esc(data.path)+'</small></p><h4>近期更新</h4>'+
      data.updates.map(x=>'<p><b>'+esc(x.number+' '+x.title)+'</b><br>'+esc(x.detail)+'</p>').join(''))
  } catch(e) { if (tab===ticket) update('notes',esc(e.message)) }
}
$('journal').ontoggle=loadJournal

function notice(text) {
  clearTimeout(toastTimer)
  $('notice').textContent = text
  $('notice').hidden = false
  toastTimer = setTimeout(()=>$('notice').hidden = true,4600)
}
function fatal(text) {
  closed = true
  $('controls').hidden = true
  $('main').hidden = true
  $('fatal').hidden = false
  $('online').textContent = '已断开'
  $('fatal').textContent = text
}
function update(id,html,scroll=false) {
  const el = $(id)
  if (el._html === html) return
  const down = el.scrollTop + el.clientHeight >= el.scrollHeight-20
  el._html = html
  el.innerHTML = html
  if (scroll && down) el.scrollTop = el.scrollHeight
}
const provider = () => $('provider').value
const options = (values,names) => values.map(id=>'<option value="'+esc(id)+'">'+esc(names[id])+'</option>').join('')
update('provider',options(['local',...providers],providerNames))
update('protocol',options(Object.keys(protocolNames),protocolNames))
function connectionParams() {
  return {provider:provider(),endpoint:$('endpoint').value.trim(),protocol:$('protocol').value}
}
function sameEndpoint() {
  const {provider:id,endpoint,protocol} = connectionParams()
  if (!endpoint || protocol !== state.config.protocols[id]) return false
  try { return normalizeEndpoint(id,endpoint) === normalizeEndpoint(id,state.config.endpoints[id]) }
  catch { return false }
}
function renderKey() {
  const {provider:id,endpoint} = connectionParams()
  const saved = state.saved.includes(id), usable = saved && sameEndpoint(), optional = allowsNoKey(id,endpoint)
  $('clearKey').hidden = !saved
  $('copyKey').hidden = tab==='main' || saved || !sameEndpoint() || !!$('key').value
  $('key').placeholder = usable ? '已保存 · 留空保留现有密钥' : optional ? '本机服务可留空' : '输入 '+providerNames[id]+' 的 API 密钥'
  $('endpointHint').classList.toggle('warn',saved && !usable)
  $('endpointHint').textContent = saved && !usable ? '新接口不会沿用原密钥。请重新输入密钥，或先删除原密钥。' :
    id==='custom' ? '填写 API 根地址，客户端会自动拼接请求路径。' : '使用 '+protocolNames[$('protocol').value]+' 协议。'
}
const catalogs = new Map()
let catalogRequest = 0
function renderModels() {
  const id = provider(), catalog = catalogs.get(id)
  const groups = {text:[],unknown:[],other:[]}
  const names = {text:'文本对局',unknown:'其他型号 · 请先测试',other:'非对局模型 · 仅展示'}
  for (const model of catalog?.ids || suggestedModels[id] || []) groups[capabilities(id,model,$('protocol').value).kind].push(model)
  update('models','<option value="">手动输入模型 ID</option>'+Object.entries(groups).map(([group,ids])=>ids.length ?
    '<optgroup label="'+names[group]+'">'+ids.map(m=>'<option '+(group==='other'?'disabled':'')+' value="'+esc(m)+'">'+esc(m)+'</option>').join('')+'</optgroup>':'').join(''))
  $('models').value = $('model').value
  if ($('models').selectedIndex < 0) $('models').value = ''
  $('catalogHint').textContent = catalog?.hint || (catalog ? '当前接口可见 '+catalog.ids.length+' 个模型' : '可手动输入模型 ID，或刷新列表查看可用模型。')
}
async function fetchModels() {
  const params = connectionParams(), id = params.provider, key = $('key').value.trim(), ticket = ++catalogRequest
  $('catalogHint').textContent = '正在读取模型列表…'
  try {
    if (!params.endpoint) throw Error('请先填写 API 地址')
    normalizeEndpoint(id,params.endpoint)
    if (!key && !(sameEndpoint() && state.saved.includes(id)) && !allowsNoKey(id,params.endpoint)) throw Error('请先填写此接口的密钥')
    const {ids} = await invoke('models',{...params,key})
    if (ticket !== catalogRequest || id !== provider()) return
    catalogs.set(id,{ids})
    renderModels()
  } catch(e) {
    if (ticket !== catalogRequest) return
    const hint = e.message+'，可以手动输入。'
    catalogs.set(id,{ids:catalogs.get(id)?.ids || suggestedModels[id] || [],hint})
    renderModels()
  }
}
function renderEffort(preserve=false) {
  const id = provider(), model = $('model').value.trim(), caps = capabilities(id,model,$('protocol').value)
  const stored = model === state.config.models[id] ? state.config.efforts[id] : 'auto'
  const mode = $('thinking'), effort = $('effort')
  const previous = preserve ? mode.value : stored === 'none' ? 'off' : stored === 'auto' ? 'auto' : 'on'
  const level = preserve ? effort.value : stored
  const has = caps.efforts.length > 0
  mode.innerHTML = '<option value="auto">模型默认</option>'+(caps.off ? '<option value="off">关闭</option>' : '')+
    (has ? '<option value="on">开启</option>' : '')
  mode.disabled = !has
  mode.value = has && (previous !== 'off' || caps.off) ? previous : 'auto'
  const fixed=caps.efforts.length===1
  effort.disabled = mode.value !== 'on' || fixed
  effort.innerHTML = mode.value !== 'on' ? '<option value="">'+(mode.value === 'off'?'不思考':'默认')+'</option>' :
    caps.efforts.map(x=>'<option value="'+x+'">'+(x==='enabled'?'自动':levels[x]+' · '+x)+'</option>').join('')
  if (caps.efforts.includes(level) && mode.value==='on') effort.value = level
  $('effortHint').textContent = caps.control==='generic' ? '自定义模型默认不指定思考参数。若网关支持所选协议的强度参数，可手动选择并测试。' : caps.control==='budget' && mode.value==='on' ? '低、中、高分别限制思考用量为 1024、2048、3072 tokens。' : !has ? (caps.kind === 'unknown'?'未确认可用档位，使用模型默认参数。':'此模型不支持思考强度调节。') :
    fixed ? '此模型仅支持开启或关闭思考。' : !caps.off ? '此模型不支持关闭思考。强度越高，越容易超过回合时限。' :
    mode.value === 'on' ? '强度越高，响应可能越慢。超时由本地策略接替。' : ''
}
function modelFields(load=true) {
  const id = provider(), local = id === 'local'
  catalogRequest++
  $('cloud').hidden = $('test').hidden = local
  $('model').value = state.config.models[id] || ''
  $('model').required = $('endpoint').required = !local
  $('protocolRow').hidden = id!=='custom'
  $('resetEndpoint').hidden = id==='custom'
  $('endpoint').value = state.config.endpoints[id] || defaultEndpoints[id] || ''
  $('protocol').value = state.config.protocols[id] || defaultProtocols[id] || ''
  $('key').value = ''
  if (!local) {
    renderKey()
    renderModels()
    renderEffort()
    if (load && state.saved.includes(id) && !catalogs.has(id)) fetchModels()
  }
  privacy()
}
function privacy() {
  $('length').textContent = $('prompt').value.length+'/3000'
  $('dirty').textContent = dirty ? '未保存' : ''
  $('privacy').textContent = provider() === 'local' ?
    '本地策略按固定规则行动，切换到在线模型后提示词生效。' :
    '接管会发送提示词、局面摘要'+($('readChat').checked?'和最近 12 条房间互动':'')+'。完赛后会发送关键轮次摘要生成复盘。测试会保存设定并请求一次，按用量计费。'
}
function fillSettings() {
  const c = state.config
  $('provider').value = c.provider
  $('prompt').value = c.prompt
  $('readChat').checked = c.readChat
  $('reaction').value = c.reaction
  modelFields()
}
$('options').oninput = e => {
  dirty = true
  const id = e.target.id
  if (id==='provider') modelFields()
  if (['key','endpoint','protocol'].includes(id)) {
    catalogRequest++
    catalogs.delete(provider())
    if (id!=='key') {
      $('key').value=''
      renderEffort()
    }
    renderKey()
    renderModels()
  }
  if (id === 'models') {
    if (!$('models').value) { $('model').focus(); $('model').select() }
    else { $('model').value = $('models').value; renderEffort() }
  }
  if (id === 'model') { renderModels(); renderEffort() }
  if (id === 'thinking') renderEffort(true)
  privacy()
}
$('resetEndpoint').onclick = ()=>{
  $('endpoint').value = defaultEndpoints[provider()]
  $('endpoint').dispatchEvent(new Event('input',{bubbles:true}))
}
async function save(clear=false) {
  if (!$('options').reportValidity()) throw Error('请补全模型设置')
  await flushTuning()
  const effort = $('thinking').value === 'on' ? $('effort').value : $('thinking').value==='off' ? 'none' : 'auto'
  const params = connectionParams()
  if (params.provider!=='local') normalizeEndpoint(params.provider,params.endpoint)
  await invoke('configure',{...params,model:$('model').value.trim(),key:$('key').value.trim(),clear,effort,
    prompt:$('prompt').value,readChat:$('readChat').checked,reaction:$('reaction').value})
  drafts.delete(tab)
  if (clear) catalogs.delete(provider())
  $('key').value = ''
  dirty = false
  await refresh(true)
}
const defaultServer = () => state?.servers?.online || $('server').defaultValue
const serverName = a => a.server==='online' || a.base===defaultServer() ? '默认服务器' : a.base || a.server
function showServer() {
  const custom = $('server').value.trim() !== defaultServer()
  $('serverHint').hidden = !custom
  $('resetServer').disabled = !custom
}
let relogin
function resetLogin(account) {
  relogin = account?.id
  $('password').value = $('name').value = ''
  $('server').value = account?.base || defaultServer()
  $('loginTitle').textContent = account ? '重新登录 · '+account.display : '登录游戏账号'
  $('cancelRelogin').hidden = !account
  $('accountLimit').hidden = !!account
  $('login').hidden = !account && state?.accounts.length>=3
  showServer()
  if (account) $('name').focus()
}
$('cancelRelogin').onclick = ()=>resetLogin()
$('server').oninput = showServer
$('resetServer').onclick = () => { $('server').value=defaultServer(); showServer() }
function renderLogin() {
  const count = state.accounts.length
  $('accountList').hidden = !count
  $('accountCount').textContent = count+' / 3'
  if (relogin && !state.accounts.some(a=>a.id===relogin)) resetLogin()
  $('login').hidden = !relogin && count>=3
  $('accountFull').hidden = !$('login').hidden
  const accounts = [...state.accounts].sort((a,b)=>Number(b.id===state.preferred)-Number(a.id===state.preferred)).map(a=>{
    const occupied = state.tabs.some(t=>t.id!==tab && t.selected===a.id && t.connection!=='expired')
    const expired = state.selected===a.id && state.connection==='expired'
    return '<div class="account">'+picture(a.avatar ?? 0)+'<div class="grow"><b>'+esc(a.display)+'</b><small>'+
      esc(serverName(a))+' · UID '+esc(a.uid)+(expired?' · 登录已过期':'')+'</small></div>'+
      (occupied ? '<small>其他标签使用中</small>' : (expired?'':btn('switch','使用账号',a.id,'compact'))+
        btn('relogin','重登',a.id,'link')+btn('forget','移除',a.id,'link warn'))+'</div>'
  })
  update('accounts',accounts.join(''))
  $('vault').textContent = state.ephemeral ? '临时模式，仅在本次运行期间记住会话与密钥。' : '登录会话保存在本机，应用不会保存游戏密码。'
}
async function list(force=false) {
  if (state.connection !== 'online' || state.room || state.agent.active || state.resident.enabled) return
  if (listKey !== state.selected) { listMode = 'hall'; force = true; listKey = state.selected }
  if (!force && Date.now() - lastList < 8500) return
  lastList = Date.now()
  const n = ++requestNo, saves = listMode === 'saves'
  const rows = await invoke(listMode)
  if (n !== requestNo || state.room || state.connection!=='online') return
  $('hallTitle').textContent = saves ? '我的存档' : '房间列表'
  $('saves').textContent = saves ? '返回大厅' : '继续对局'
  update('rooms', rows.map(o => {
    const watch = !saves && !o.member && (o.phase !== 'lobby' || o.count>=8)
    const detail = saves ? '共 '+o.count+' 人' : '真人 '+o.humans+' · 人机 '+o.bots+' · 观战 '+o.watching
    return '<div class="room">'+picture(o.avatar)+'<div class="grow"><b>'+esc(o.host || '存档')+' · '+esc(o.code)+'</b><small>'+
      esc(modeTitle(o)+' · '+(phase[o.phase]||'')+(o.round?' 第 '+o.round+' 轮':'')+'　'+detail)+'</small></div>'+
      btn(saves?'resume':'join',saves?'恢复':watch?'观战':o.member?'返回':'加入',o.code)+'</div>'
  }).join('') || '<div class="empty">'+(saves?'没有可恢复的对局':'暂无可见房间，可以创建房间或使用邀请链接。')+'</div>')
}
const amount = n => Number(n || 0).toLocaleString('zh-CN')
function usageNote(u) {
  return [u.pending && u.pending+' 次请求中',u.unknown && u.unknown+' 次未返回用量，未计入'].filter(Boolean).join(' · ')
}
function renderUsage() {
  const {usage:u,session:s} = state.agent
  update('serviceUsage',icon('record')+'<strong>本标签用量</strong><span>'+amount(s.total)+' tokens · '+amount(s.calls)+' 次请求</span>'+
    '<small>自应用启动起，含模型测试。'+esc(usageNote(s))+'</small>')
  const box = (label,value) => '<div><small>'+label+'</small><strong>'+amount(value)+'</strong></div>'
  const groups=Object.entries(u.byPurpose || {})
  $('costs').hidden=!groups.length
  update('costRows',groups.map(([name,g])=>'<tr><th scope="row">'+esc(name)+'</th>'+
    [g.calls,g.cancelled,g.unknown,g.total].map(n=>'<td>'+amount(n)+'</td>').join('')+'</tr>').join(''))
  update('usageTotal','<div class="metrics">'+box('本局 tokens',u.total)+box('输入',u.input)+box('输出',u.output)+box('请求次数',u.calls)+'</div>'+
    '<small>输入含缓存 '+amount(u.cached)+(u.cancelled?' · 已取消 '+amount(u.cancelled)+' 次':'')+' · 输出含思考 '+amount(u.reasoning)+(usageNote(u)?' · '+usageNote(u):'')+'</small>')
}
// Keep existing messages mounted so a new chat or read receipt cannot replay them.
function renderChats(r) {
  const feed=$('chats'), scope=JSON.stringify([tab,state.selected,r.code])
  feed._html=undefined
  if (feed.dataset.scope!==scope) { feed.dataset.scope=scope; feed.replaceChildren() }
  const pin=feed.scrollTop+feed.clientHeight>=feed.scrollHeight-20
  if (!r.chats.length) {
    if (feed.textContent!=='还没有聊天消息') feed.textContent='还没有聊天消息'
    return
  }
  if (!feed.children.length) feed.replaceChildren()
  const rows=new Map([...feed.children].map(p=>[Number(p.dataset.seq),p]))
  const visible=new Set(r.chats.map(m=>m.seq))
  for (const [seq,p] of rows) if (!visible.has(seq)) p.remove()
  for (const x of r.chats) {
    let row=rows.get(x.seq)
    if (!row) {
      row=document.createElement('p')
      row.dataset.seq=x.seq
      const title=x.sticker?'表情 · ':x.emote?'动作 · ':''
      const art=x.emote?pose(x.piece,x.emote):picture(x.piece)
      row.innerHTML=art+'<b>'+esc(x.mine?'我':x.name)+'</b>　'+esc(title+x.text)+' <small></small>'
      feed.append(row)
    }
    row.querySelector('small').textContent=x.modelSeen?'模型已读':!state.config.readChat?'读取关闭':''
  }
  if (pin) feed.scrollTop=feed.scrollHeight
}
function renderGestures(r) {
  const items=r.gestures || []
  if (!items.length || r.phase==='over') return update('gestures','')
  const me=r.players.find(p=>p.mine)
  const hint=r.canGesture?'点击发给同桌':r.paused?'游戏已暂停':me?.out?'本局已出局':me?.auto?'托管中':
    me?.current?'等其他玩家行动时可用':['opening','order','auction','ballot'].includes(r.phase)?'当前阶段暂不可用':'请稍候'
  const cards=items.map(({item,label})=>{
    const special=item==='signature', title=esc((special?'招牌动作 · ':'')+label)
    return '<button type="button" data-op="emote" data-value="'+esc(item)+'" aria-label="'+title+'" title="'+title+'">'+
      pose(r.piece,item)+'<span>'+esc(label)+'</span></button>'
  })
  update('gestures','<div class="row"><b>棋子互动</b><small></small></div><div class="gesture-menu">'+cards.join('')+'</div>')
  $('gestures').querySelector('small').textContent=hint
  for (const button of $('gestures').querySelectorAll('button')) button.disabled=!r.canGesture
}
let shownRecord, fetchedRecord
function renderDecisions() {
  const rows = state.records, list = $('records')
  const old = list.value
  update('records','<option value="">跟随最新</option>'+rows.map(o=>'<option value="'+esc(o.id)+'">'+time(o.at)+' · '+esc((o.action || o.trigger || '').slice(0,26))+'</option>').join(''))
  list.value = rows.some(o=>String(o.id)===old) ? old : ''
  const entry = rows.find(o=>o.id===Number(list.value)) || rows[0]
  $('context').hidden = !entry
  list.disabled = !rows.length
  if (!entry) {
    shownRecord = fetchedRecord = null
    $('context').open = false
    update('snapshot','')
    return update('summary','<small>接管后可以查看每次决策的局面、可选操作和依据。</small>')
  }
  const {action,reason,trigger,model,source,status,usage,sent,error,fallback,effort} = entry
  const level = effort === 'none'?'关闭思考':levels[effort]?'思考强度 '+levels[effort]: '默认参数'
  const label = [time(entry.at),entry.round?'第 '+entry.round+' 轮':null,phase[entry.phase],trigger,source,
    model && source!==model?model:null,model?level:null].filter(Boolean)
  const usageSummary = usage ? amount(usage.total)+' tokens（输入 '+amount(usage.input)+' / 输出 '+amount(usage.output)+'）' :
    model ? entry.elapsed == null?'请求中':'用量未返回' : '未调用模型'
  update('summary','<small>'+esc(label.join(' · '))+'</small>'+(entry.event?'<p class="focus">'+esc(entry.event)+'</p>':'')+
    '<div class="result"><b class="'+(entry.pricing?.价格风险?'trade-risk':'')+'">'+esc(action || sent || (status==='决策中'?'正在决策…':trigger))+
    '</b><span>'+esc(status)+'</span></div>'+(reason?'<p>'+esc(reason)+'</p>':'')+
    (action && sent?'<p>同步互动　'+esc(sent)+'</p>':'')+
    (entry.cancelReason?'<p>'+esc(entry.cancelReason)+'</p>':'')+
    (error || fallback?'<p class="warn">'+esc(error || fallback)+'</p>':'')+
    '<small>'+esc(usageSummary)+(entry.elapsed != null?' · '+esc(entry.elapsed)+' ms':'')+'</small>')
  shownRecord = entry
  if ($('context').open) showContext()
}
async function showContext() {
  if (!shownRecord || shownRecord.id === fetchedRecord?.id && shownRecord.status === fetchedRecord.status && state.room.code === fetchedRecord.code) return
  const record = shownRecord, ticket=tab, code=state.room.code
  fetchedRecord = {...shownRecord,code:state.room.code}
  const id = record.id
  update('snapshot','正在读取局面…')
  try {
    const {context:data} = await invoke('decision',{id})
    if (ticket!==tab || code!==state.room?.code || shownRecord?.id !== id || shownRecord.status !== record.status) return
    const {最近聊天:chats,选项:options,全桌事件:events,...board} = data
    if (record.trigger==='模型复盘') {
      update('snapshot','<h4>复盘依据</h4><pre>'+esc(JSON.stringify(board,null,2))+'</pre>')
      return
    }
    const feed = events?.map(e=>'<li>'+esc(e.事件)+'</li>').join('')
    const messages = chats?.map(m=>'<li><b>'+esc(m.发言人)+'</b> · '+esc(m.类型)+'　'+esc(m.内容)+'</li>').join('')
    const choices = options.map(o=>'<li class="'+(o.choice===record.choice?'picked ':'')+(o.risk?'trade-risk':'')+'">'+esc(o.label)+'</li>').join('')
    update('snapshot',(record.model?'<p>此处保留本机局面快照，发给模型的内容会按本次用途精简。</p>':'')+(feed?'<h4>全桌事件</h4><ul>'+feed+'</ul>':'')+'<h4>当时可见的互动</h4><ul>'+(messages || (chats?'暂无互动':'已关闭读取'))+'</ul>'+
      '<h4>可选操作</h4><ol>'+(choices || '本次仅判断是否互动')+'</ol><h4>局面快照</h4><pre>'+esc(JSON.stringify(board,null,2))+'</pre>')
  } catch(e) { if (ticket===tab && code===state.room?.code && shownRecord?.id === id) update('snapshot',esc(e.message)) }
}
$('context').ontoggle = ()=>{ if ($('context').open) showContext() }
$('records').onchange = renderDecisions
const ruleDialog=$('ruleDialog')
const ruleMode=$('ruleMode')
ruleMode.innerHTML=Object.entries(modes).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')
function renderRuleFields() {
  $('roundsLabel').hidden=$('ruleRounds').disabled=ruleMode.value!=='rounds'
  $('minutesLabel').hidden=$('ruleMinutes').disabled=ruleMode.value!=='time'
  $('ruleHint').textContent=ruleMode.value==='last'?'存活到最后的玩家获胜。':
    ruleMode.value==='time'?'时间结束后按净资产排名。':'达到指定轮数后按净资产排名。'
}
ruleMode.onchange=renderRuleFields
$('cancelRules').onclick=()=>ruleDialog.close()
let editRules
$('ruleSettings').onclick=()=>{
  const r=state.room
  if (!r?.host || r.phase!=='lobby') return
  editRules={code:r.code,rev:r.rev}
  ruleMode.value=r.config.mode
  $('ruleRounds').value=r.config.rounds
  $('ruleMinutes').value=r.config.minutes
  $('ruleSeconds').value=r.config.seconds
  $('ruleError').textContent=''
  renderRuleFields()
  ruleDialog.showModal()
}
form('ruleForm',async()=>{
  const mode=ruleMode.value
  const args={...editRules,mode,seconds:$('ruleSeconds').valueAsNumber}
  if(mode==='rounds') args.rounds=$('ruleRounds').valueAsNumber
  if(mode==='time') args.minutes=$('ruleMinutes').valueAsNumber
  try {await operation('rules',args);ruleDialog.close()}
  catch(e){$('ruleError').textContent=e.message}
})
function priceNote(bid) {
  if (bid.建议补差==null) return ''
  const warning=bid.价格风险 ? ' · <strong class="trade-risk">'+esc(bid.价格风险)+'</strong>' : ''
  return ' · 补差 '+esc(bid.实际补差)+' / 建议 '+esc(bid.建议补差)+warning
}
function renderTrades(r,me) {
  const trades = r.trades || []
  $('tradePanel').hidden = !trades.length
  if (!trades.length) return
  $('tradeCount').textContent = '公开议价 · '+trades.length+' 笔'
  const name = seat => seat===me?.seat ? '我' : r.players.find(p=>p.seat===seat)?.name || '第 '+seat+' 席'
  const terms = b => name(b.报价席位)+' 向 '+name(b.收件席位)+' 报价，交付 '+(b.交付 || '无')+'，索取 '+(b.索取 || '无')
  update('offers',trades.map(t=>{
    const b=t.最新
    const status=b.报价席位===me?.seat ? '等待对方回复' : b.收件席位===me?.seat ? '待我回复' : '议价中'
    const history=t.历史?.length ? '<details><summary>之前的报价</summary><ol>'+
      t.历史.map(bid=>'<li>'+esc(terms(bid))+priceNote(bid)+'</li>').join('')+'</ol></details>' : ''
    return '<div><b>'+status+'</b><span>'+esc(terms(b))+priceNote(b)+'</span><small>'+
      (t.换地契约?'免税契约 · ':'')+'第 '+esc(t.报价次数)+' 次报价 · 还剩 <span></span> 秒</small>'+history+'</div>'
  }).join(''))
  // A ticking deadline should not collapse an open price history.
  $('offers').querySelectorAll('small span').forEach((el,i)=>el.textContent=trades[i].剩余秒数)
}
let estateSeat = 0
function estateButton(p) {
  const count = p.estates?.reduce((n,group)=>n+group.plots.length,0)
  if (!count) return '<small>暂无地产</small>'
  return '<button type="button" class="link" data-estate-seat="'+p.seat+'" aria-controls="estates" aria-label="查看'+
    esc(p.name)+'的名下地产，共 '+count+' 块">地产 '+count+' 块</button>'
}

function renderEstates(r) {
  const player = r.players.find(p=>p.seat===estateSeat)
  if (!player?.estates?.length) estateSeat=0
  $('players').querySelectorAll('[data-estate-seat]').forEach(b=>{
    b.setAttribute('aria-expanded',String(+b.dataset.estateSeat===estateSeat))
  })
  $('estates').hidden=!estateSeat
  if (!estateSeat) return update('estates','')
  const cities = player.estates.map(({city,plots,bond})=>{
    const left = 3-plots.length
    const status = bond ? '羁绊生效' : left>0 ? '还差 '+left+' 块' : '未生效'
    return '<div class="estate-city"><div class="row wrap"><b>'+esc(city)+'</b><small>'+plots.length+' 块</small>'+
      '<span class="'+(bond?'lit':left===1?'near':'')+'">'+status+'</span></div>'+
      plots.map(t=>'<span>'+esc(t.name)+' <small>'+esc(t.level)+' 级</small></span>').join('')+'</div>'
  })
  update('estates','<div class="row wrap"><b>'+esc(player.name)+' · 名下地产</b><small>同城 3 块激活羁绊</small></div>'+
    '<div class="estate-grid">'+cities.join('')+'</div>')
}
function renderRoom(r) {
  const ai = state.agent, me = r.players.find(p=>p.mine), lobby = r.phase==='lobby'
  $('gamePanel').classList.toggle('lobby',lobby)
  $('modeTitle').textContent=modeTitle(r.config)
  $('turnLimit').textContent='每次操作 '+r.config.seconds+' 秒'
  $('ruleSettings').hidden=!lobby || !r.host
  $('roomTitle').textContent = (r.private?'私房 ':'房间 ')+r.code
  $('round').textContent = lobby ? r.players.length+'/8 席' : '第 '+r.round+' 轮'
  $('upkeep').hidden=!r.turnUpkeep
  $('upkeep').textContent=r.turnUpkeep?'生活费 −'+r.turnUpkeep.toLocaleString('zh-CN'):''
  $('rentBoost').hidden=!r.rentBoostPct
  $('rentBoost').textContent=r.rentBoostPct?'租金 +'+r.rentBoostPct+'%':''
  const editable=lobby && r.host && me && r.players.some(p=>p.bot)
  const editing=editable && r.players.find(p=>p.bot && p.seat===editSeat)
  if (!editing) editSeat=0
  update('players',r.players.map(p=>'<div class="player '+(p.mine?'mine ':'')+(p.current?'current':'')+'">'+(lobby?miniature(p.piece):picture(p.piece))+
    '<div><b>'+esc(p.name)+(p.mine?'（我）':'')+'</b><small>'+(p.pieceName && !p.bot?esc(p.pieceName)+' · ':'')+(p.out?'已出局':!p.online?'已离线':lobby?(p.piece<0?'选棋中':p.bot?'人机':'已就绪'):'现金 '+esc(p.cash)+' · 资产 '+esc(p.worth))+'</small>'+
    (lobby?'':estateButton(p))+'</div></div>').join(''))
  renderEstates(r)
  let stage = !me ? '<b>当前为观战席</b> '+(lobby ? btn('seat','申请上台') : '本局已开局，只有原参赛账号能继续行动。') : ''
  if (lobby && me) {
    const target=editing || me
    const controls=editable?'<select id="pickSeat" aria-label="为谁选角"><option value="0">本人</option>'+
      r.players.filter(p=>p.bot).map(p=>'<option value="'+esc(p.seat)+'" '+(editSeat===p.seat?'selected':'')+'>替 '+esc(p.name)+' 选角</option>').join('')+'</select>':''
    stage+='<div class="piece-bar"><b>棋子盒</b><span>'+esc(target.pieceName || '请选择')+'</span>'+
      '<small>'+state.pieces.length+' 款</small><span class="spacer"></span>'+controls+'</div>'+pieceGrid(target.piece,r)
    stage+='<p>'+(editing?'正在替人机选角，不会更改你的首选。':(r.host?'选好棋子后可在下方开局。':'等待房主开局。')+' 手动选角会更新下局首选。')+'</p>'
  } else if (!lobby) {
    stage += '<b>'+(r.paused?'游戏已暂停':r.phase==='over'?'本局结束 · 获胜 '+esc(r.winners?.join('、')) :
      esc(r.turn)+' · '+(phase[r.phase] || esc(r.phase))+'　'+Math.ceil(r.remainingMs/1000)+' 秒')+'</b>'
    if (r.card) stage += '<p>'+esc(r.card.filter(Boolean).join(' · '))+'</p>'
    if (r.trade) {
      const t=r.trade
      const bid=b=>'第 '+b.报价席位+' 席报价 · 我收 '+b.我收+' / 我付 '+b.我付+' · 税 '+(b.我方税 ?? 0)
      stage+='<p><b>收到报价 · 还剩 '+esc(t.剩余秒数)+' 秒</b> · 第 '+esc(t.发起席位)+' 席发起'+(t.换地契约?' · 免税契约':'')+
        '<br>'+esc(bid(t.最新))+priceNote(t.最新)+(t.上次?'<br><small>上次 · '+esc(bid(t.上次))+priceNote(t.上次)+'</small>':'')+'</p>'
    }
  }
  update('stage',stage)
  renderTrades(r,me)
  $('mode').textContent = (ai.active?'接管中 · ':ai.paused?'已暂停 · ':'手动 · ')+(ai.fallback?'本地接替':ai.model || '本地策略')
  $('activity').textContent = ai.active ? (ai.afterMs?'赛后交流 · 剩 '+Math.ceil(ai.afterMs/1000)+' 秒':ai.deciding?'正在决策':r.paused?'等待继续':lobby?'等待开局':'等待行动')+(ai.model?' · 已调用 '+ai.calls+' 次':'') :
    ai.paused ? '由你操作' : '聊天 '+rateText(state.config.chatRate)+' · 表情 '+rateText(state.config.stickerRate)+
      ' · 主动建议 '+(state.config.adviceRate && !state.config.idleSeconds ? '暂停' : rateText(state.config.adviceRate))
  $('toggle').textContent = ai.active?(ai.afterMs?'结束交流':'暂停接管'):r.phase==='over'?'交流已结束':ai.paused?'恢复接管':'开始接管'
  $('toggle').parentElement.classList.toggle('active',ai.active)
  $('toggle').disabled = !ai.active && (!me || me.out || r.phase==='over' || me.piece < 0 || state.connection !== 'online')
  update('owner', !r.host || r.phase==='over' ? '' : lobby ? (r.players.length<3?btn('fill','补人机至 3 席'):'')+btn('start','房主开局') :
    r.paused?btn('continue','继续游戏'):btn('pause','暂停全桌'))
  update('manual', ai.active || !r.options.length ? '' : '<div class="row wrap">'+r.options.map(o=>btn('act',o.label,[r.code,r.rev,o.choice].join('/'),o.risk?'trade-risk':'')).join('')+'</div>')
  renderDecisions()
  renderChats(r)
  renderGestures(r)
  update('events',state.events.map(e=>'<p><small>'+time(e.at)+'</small>　'+esc(e.text)+'</p>').join(''),true)
  update('history',(r.history || []).map(x=>'<p>'+esc(x)+'</p>').join(''),true)
  update('reactions',Number.isSafeInteger(r.piece) && r.piece>=0 ? Object.entries(state.stickers).map(([k,v])=>
    '<button data-op="sticker" data-value="'+esc(k)+'" title="'+esc(v)+'" aria-label="'+esc(v)+'" '+(r.canSticker?'':'disabled')+'>'+
    '<span>'+esc(v)+'</span><img src="art/sticker-'+r.piece+'.webp" alt=""></button>').join('') : '')
}
async function refresh(force=false) {
  const n = ++refresh.sequence
  const data = await invoke('view').catch(e=>{
    if (e.message.includes('标签已关闭') && tab!=='main') {tab='main'; dirty=false; resetLogin(); catalogs.clear(); return invoke('view')}
    throw e
  })
  if (n !== refresh.sequence || closed) return
  const prev = state
  if (prev?.room?.code!==data.room?.code || prev?.room?.rev!==data.room?.rev) editSeat=0
  state = data
  if (!prev || prev.connection==='online' && state.connection==='offline') resetLogin()
  if (prev?.tab!==state.tab || prev?.room?.code!==state.room?.code || prev?.selected!==state.selected || prev?.room?.phase==='lobby' && state.room?.phase!=='lobby') {
    estateSeat=0
    document.querySelector('.desk').scrollTop=0
  }
  if (prev?.tab!==state.tab) document.querySelector('.settings-body').scrollTop=0
  if (state.update) appUpdates.render(state.update)
  if(ruleDialog.open && (!state.room?.host || state.room.phase!=='lobby' || state.room.code!==editRules.code)) ruleDialog.close()
  const connected = state.connection==='online', r = state.room
  $('main').hidden = false
  renderUsage()
  renderTabs()
  $('journal').hidden = !state.selected
  if (state.room?.phase==='over' && (prev?.room?.phase!=='over' ||
    state.records?.[0]?.trigger==='模型复盘' && state.records[0].status!==prev?.records?.[0]?.status)) loadJournal()
  $('hall').querySelectorAll('button,input').forEach(el=>el.disabled=state.resident.enabled)
  $('rooms').hidden = $('invites').hidden = state.resident.enabled
  $('online').textContent = ({online:'游戏在线',offline:'未登录',reconnecting:'正在重连',expired:'会话过期'})[state.connection] || '连接中'
  $('online').classList.toggle('live',connected)
  if (!dirty && (force || JSON.stringify(prev?.config)!==JSON.stringify(state.config))) fillSettings()
  $('save').disabled = $('test').disabled = $('fields').disabled = state.agent.active || state.resident.enabled
  $('saving').textContent = state.resident.enabled?'常驻中，关闭常驻并暂停接管后可改模型及风格。':state.agent.active ? '暂停接管后可以修改设定。' : state.ephemeral?'临时模式 · 退出应用后需重新输入密钥。':''
  const inRoom = !!r && state.connection !== 'expired'
  $('lounge').hidden = inRoom
  $('table').hidden = !inRoom
  if (inRoom) renderRoom(r)
  else {
    $('auth').hidden = connected
    $('hall').hidden = !connected
    shownRecord = fetchedRecord = null
    $('context').open = false
    $('records').value = ''
    update('snapshot','')
    const a = state.accounts.find(a=>a.id===state.selected)
    $('welcome').textContent = connected ? '你好，'+state.player : '准备好上桌了吗？'
    $('subtitle').textContent = connected && a ? serverName(a)+'　UID '+a.uid : '登录游戏账号，和朋友一起开局。'
    const mascot = fullBody(connected ? a?.avatar ?? 0 : 0)
    if ($('mascot').dataset.art !== mascot) {
      $('mascot').dataset.art=mascot
      $('mascot').src=mascot
    }
    if (!connected) {
      if (listKey!=null) requestNo++
      listKey = null
      renderLogin()
    } else {
      update('invites',state.invites.map(m=>'<div class="room"><div class="grow">'+esc(m.from)+' 邀请你'+(m.watch?'观战':'入座')+'</div>'+btn('join','接受邀请',m.code)+'</div>').join(''))
      if (!loading || force) await list(force || !!prev?.room)
    }
  }
}
refresh.sequence = 0
async function run(fn) {
  if (loading) return
  loading = true
  try { await fn() }
  catch(e) { notice(e.message) }
  finally { loading = false }
}
async function operation(op,args) {
  await flushTuning()
  const result = await invoke(op,args)
  if (op === 'login' || op === 'switch') resetLogin()
  if (op === 'forget' && !result.revoked) notice('本机记录已删除，但服务端会话未能撤销')
  if (['join','resume','create','leave','disconnect'].includes(op)) $('code').value = $('text').value = ''
  if (op === 'join' && !result.room?.seated) notice('房间已开局或已满，当前为观战席')
  await refresh(true)
}
function form(id,fn) {
  $(id).onsubmit = e => { e.preventDefault(); run(fn) }
}
form('options',async()=>{ await save(); notice('玩家设定已保存') })
form('login',async()=>{
  const password = $('password').value
  $('password').value = ''
  const address = $('server').value.trim()
  const server = address===defaultServer() ? 'online' : address
  const b = $('signIn'), label = b.querySelector('span')
  label.textContent = '正在连接…'
  b.disabled=true
  try { await operation('login',{server,name:$('name').value.trim(),password}) }
  finally { b.disabled=false; label.textContent = '登录并查看房间' }
})
form('join',()=>operation('join',{code:$('code').value.trim()}))
form('say',async()=>{ await operation('say',{text:$('text').value}); $('text').value = '' })
$('stage').addEventListener('change',e=>{
  if(e.target.id!=='pickSeat') return
  editSeat=Number(e.target.value)
  renderRoom(state.room)
})
document.addEventListener('click', e => {
  const b = e.target.closest('button')
  if (!b || b.disabled || (b.form && b.type === 'submit') || closed && b.id!=='shutdown') return
  if (b.dataset.estateSeat) {
    const seat=+b.dataset.estateSeat
    estateSeat=seat===estateSeat ? 0 : seat
    return renderEstates(state.room)
  }
  const {op,value,style} = b.dataset
  if (op==='prefer') return pickPreference(+value)
  if (op==='piece' && b.classList.contains('chosen')) return
  if (b.dataset.tab) return run(()=>changeTab(b.dataset.tab))
  if (style !== undefined) {
    $('prompt').value = styles[style]
    dirty = true
    privacy()
    return
  }
  if (b.id === 'toggle' && state.agent.active) {
    invoke('stop').then(()=>refresh(true)).catch(e=>notice(e.message))
    return
  }
  run(async()=>{
    if (op) {
      if (op === 'relogin') return resetLogin(state.accounts.find(a=>a.id===value))
      if (op === 'forget') {
        if (!confirm('从本机移除该账号并撤销本次登录会话？')) return
        await operation(op,{id:value})
        return resetLogin()
      }
      if (op === 'act') {
        const [code,rev,choice] = value.split('/')
        return operation(op,{code,rev:+rev,choice:+choice})
      }
      const args = {switch:{id:value},piece:{piece:+value,code:state.room?.code,rev:state.room?.rev,botSeat:editSeat || undefined},join:{code:value},resume:{code:value},sticker:{sticker:value},
        emote:{item:value,code:state.room?.code,rev:state.room?.rev}}
      return operation(op,args[op] || {})
    }
    switch (b.id) {
      case 'addTab': return changeTab((await invoke('new_tab')).id)
      case 'closeTab':
        if (confirm('删除当前标签的参数与独立 API 密钥？已保存的游戏账号和历史复盘会保留。')) {
          await flushTuning()
          await invoke('close_tab')
          await changeTab('main',true)
        }
        break
      case 'copyKey':
        await invoke('copy_key',{from:'main',...connectionParams(),model:$('model').value.trim()})
        catalogs.delete(provider())
        $('key').value=''
        await refresh(true)
        renderKey()
        await fetchModels()
        notice('已独立复制，可在当前标签单独更换')
        break
      case 'reloadModels': return fetchModels()
      case 'test':
        await save()
        b.textContent = '测试中…'
        try { notice((await invoke('test')).message) } finally { b.textContent = '测试模型' }
        break
      case 'clearKey':
        if (confirm('删除当前服务商的原密钥并保存其他设定？')) { await save(true); notice('已移除密钥') }
        break
      case 'refresh': await list(true); break
      case 'saves': listMode = listMode === 'hall' ? 'saves' : 'hall'; await list(true); break
      case 'leave':
        if (state.room.owner && state.room.phase === 'lobby' && !confirm('房主离开准备房会解散房间，确认离开？')) return
        await operation('leave',{code:state.room.code})
        break
      case 'toggle': {
        const code = state.room.code
        if (dirty) await save()
        const {provider:id,endpoints} = state.config
        if (id!=='local' && !state.saved.includes(id) && !allowsNoKey(id,endpoints[id])) throw Error('请先填写并保存 API 密钥')
        await operation('auto',{code})
        break
      }
      case 'shutdown':
        if (state?.tabs.some(t=>t.code || t.resident) && !confirm('将停止所有账号的常驻和接管，并断开所有游戏连接。确认关闭？')) return
        await flushTuning()
        await invoke('shutdown')
    }
  })
})
try {
  await refresh(true)
  if (!state.update) appUpdates.status()
  let failures = 0
  async function poll() {
    if (closed) return
    try {
      if (!loading) await refresh()
      if (!state.update) appUpdates.status()
      failures = 0
    } catch(e) {
      if (++failures===4) notice('暂时无法刷新，正在重试。'+e.message)
    }
    setTimeout(poll,state?.room ? 650 : 1600)
  }
  setTimeout(poll,800)
} catch(e) { fatal(e.message+'。请退出并重新打开糕糕的AI朋友们。') }
