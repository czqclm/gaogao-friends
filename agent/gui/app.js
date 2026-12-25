import { modeTitle, modes } from './rules.js'
import { capabilities, levels, providers, providerNames, suggestedModels, defaultEndpoints, defaultProtocols,
  protocolNames, normalizeEndpoint, allowsNoKey } from './capabilities.js'
import { setupUpdates } from './updates.js'
import { applyView } from './frames.js'
import { ManualMenu } from './manual.js'
import { fullBody, picture, miniature, pose, fallbackImage } from './art.js'
const $ = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon = name => '<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>'
document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement) fallbackImage(e.target) }, true)
for (const img of document.images) if (img.complete && !img.naturalWidth) fallbackImage(img)
const btn = (op,title,value='',cls='') => '<button type="button" class="'+cls+'" data-op="'+op+'" data-value="'+esc(value)+'">'+esc(title)+'</button>'
const manualMenu=new ManualMenu(esc,btn)
const clockFormat = new Intl.DateTimeFormat('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'})
const time = at => clockFormat.format(at)
function setText(id,value) {
  const field=$(id)
  if (field && field.textContent!==value) field.textContent=value
}
function flag(field,key,value) {
  if (field[key]!==!!value) field[key]=!!value
}
function attr(field,key,value) {
  if (field.getAttribute?.(key)!==String(value)) field.setAttribute(key,String(value))
}
const phase = {lobby:'准备中',paused:'已暂停',playing:'进行中',opening:'选择天赋与骰子',order:'开局排序',roll:'准备掷骰',ballot:'全员投票',
  moving:'移动中',path:'选择路线',chance:'机遇卡',chanceChoice:'机遇选择',challenge:'挑战卡',prize:'挑战奖励',buy:'买地',buyout:'收购',
  upgrade:'升级',shop:'商店',auction:'拍卖',defense:'防御',jailed:'停留',liquidate:'紧急变卖',settle:'决胜结算',result:'事件结算',over:'已结算'}
const pauseReasons={offline:'等待离线玩家重连',manual:'房主暂停了对局',away:'等待房主恢复对局'}
const styles = [
  '重视现金流，保留至少 600 金币。优先集齐同城第三块地，再升级高租金地块。说话礼貌简短。',
  '前期大胆买地，争取连成街区。看准机会竞拍和收购，优先压制资产第一名。落后时敢走挑战路线。语气自信。',
  '喜欢挑战和稀奇道具，有机会就制造反转。赢了夸夸对手，失误就自嘲。用轻松幽默的短句，不刷屏。'
]
let state, dirty = false, toastTimer, closed = false, loading = false, lastList = 0
let listMode = 'hall', listKey, requestNo = 0
let roomFilter='all', rooms=[], listBusy=false, capacity=null
let tab = 'main'
const invoke = (op,args={}) => window.friends.invoke(op,{tab,...args})
const appUpdates = setupUpdates(() => state?.tabs.some(t => t.code || t.resident || t.active))
const drafts = new Map()
const panels=new Map(), chatDrafts=new Map(), modelTests=new Map()
const seatRequests=new Map(), seatFeedback=new Map(), readBySeat=new Map()
function showPanel(panel,load=true) {
  const model=panel==='model'
  panels.set(tab,model?'model':'controls')
  $('controlPanel').hidden=model
  $('modelPanel').hidden=$('modelFooter').hidden=!model
  $('showModel').setAttribute('aria-pressed',String(model))
  $('showControls').setAttribute('aria-pressed',String(!model))
  document.querySelector('.settings-body').scrollTop=0
  if (model && load && !dirty && state.saved.includes(provider()) && !catalogs.has(provider())) void fetchModels()
}
function renderSidebar() {
  const {agent:ai,config,room:r}=state
  const local=config.provider==='local'
  const label=local?'本地策略':providerNames[config.provider]+' · '+config.models[config.provider]
  const detail=local?'无需密钥，按固定规则行动':ai.fallback?'接口暂不可用，本地策略接替中':
    '单次决策最多等待 '+config.decisionSeconds+' 秒 · 服务商可能计费'
  update('modelSummary',icon('wand')+'<span class="grow"><b>'+esc(label)+'</b><small>'+esc(detail)+'</small></span>'+icon('right'))
  setText('frequencyState',ai.quiet?'本局已静默':'实时生效')
  const tip=!state.selected?['第一次上桌','登录游戏账号，加入朋友的房间或先练习 3 轮。入座后点「开始接管」，随时可以暂停。']:
    !r?['和 AI 同桌','自己在网页玩时，用另一个账号在这里加入同一房间。每个标签可以选择不同的模型和棋子。']:
    !r.seated?['当前为观战席','你可以参与聊天。准备房有空位时，可申请上台并选棋子。']:
    r.phase==='over'?['对局结束','展开「对局复盘」查看关键收支和下局建议。复盘按游戏账号分开保存。']:
    ai.quiet?['本局静默中','自动发言、表情和建议已暂停，你仍可手动发送消息。恢复互动后沿用滑块设置。']:
    r.phase==='lobby'?[r.host?'你是房主':'等待开局',r.host?'选好棋子、凑齐 3 席后点「房主开局」。开始接管只控制你自己的席位。':'可以先开启接管。开局后，AI 会为你选天赋和骰子。']:
    ai.active?['想自己操作？','点「暂停接管」取回操作权。只想让 AI 安静玩，可以点「本局静默」。']:
    ['轮到你时','看牌桌上的可选操作和倒计时。接管后，AI 的选择和依据会显示在「决策记录」里。']
  setText('tipTitle',tip[0])
  setText('tipText',tip[1])
  const test=modelTests.get(tab)
  flag($('testReport'),'hidden',!test)
  const locked=ai.active || state.resident.enabled
  flag($('fields'),'disabled',locked || test?.pending)
  flag($('save'),'disabled',locked || test?.pending)
  flag($('test'),'disabled',locked && !test?.pending)
  setText('testReport',test?.message || '')
  $('testReport').classList.toggle('warn',!!test?.error)
  setText('test',test?.pending?'取消测试':'测试模型')
}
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
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && /^[123]$/.test(e.key) && !document.querySelector('dialog[open]')) {
    const next=state?.tabs[Number(e.key)-1]
    if (next) {
      e.preventDefault()
      if (!e.repeat) run(()=>changeTab(next.id))
    }
    return
  }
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
  setText(id.replace('Rate','Value'),rateText(field.value))
  attr(field,'aria-valuetext',rateText(field.value)+(paused?'，空闲观察已关闭':''))
  field.style.setProperty('--fill',field.value+'%')
}
$('editIdle').onclick = ()=>{
  $('timing').open=true
  $('idleSeconds').focus()
  $('idleSeconds').select()
}
function renderTabList() {
  $('controls').hidden = false
  update('tabs',state.tabs.map((t,i)=>{
    const read=readBySeat.get(t.id)
    if (read && (read.owner!==t.selected || read.code!==t.code)) readBySeat.delete(t.id)
    const unread=t.id!==tab && t.lastChat>(readBySeat.get(t.id)?.seq || 0)
    const working=seatRequests.get(t.id)
    const attention=seatFeedback.has(t.id)?'查看提示':t.attention
    const activity = t.connection==='reconnecting'?'重连中':t.connection==='expired'?'需重登':
      working?.label || attention || (unread?'新消息':t.phase==='over'?'赛后':t.fallback?'本地接替':t.active?'接管中':t.paused?'手动':t.resident?'常驻中':t.connection==='online'?'在线':'未登录')
    const account = state.accounts.find(a=>a.id===t.selected)
    return '<button data-tab="'+esc(t.id)+'" class="'+(attention?'attention':unread?'unread':'')+'" aria-pressed="'+(tab===t.id)+
      '" aria-keyshortcuts="Meta+'+(i+1)+' Control+'+(i+1)+'" title="'+esc(t.label+' · '+(t.code?t.code+' · ':'')+activity+(unread && activity!=='新消息'?' · 新消息':'')+' · ⌘ / Ctrl + '+(i+1))+'">'+
      (account ? picture(account.avatar) : icon('account'))+'<span><b>'+esc(t.label)+'</b><small>'+
      (t.code ? '<span class="tab-room">'+esc(t.code)+'</span>':'')+esc(activity)+'</small></span></button>'
  }).join(''))
}
function renderTabs() {
  renderTabList()
  $('addTab').disabled = state.tabs.length >= 3
  $('addTab').title = $('addTab').disabled ? '最多 3 个标签' : '添加玩家标签'
  $('addTab').setAttribute('aria-label',$('addTab').title)
  $('closeTab').hidden = tab==='main'
  $('closeTab').disabled = !!state.room || state.resident.enabled || seatRequests.has(tab)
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
    prompt:$('prompt').value,reaction:$('reaction').value,readChat:$('readChat').checked,decisionSeconds:$('decisionSeconds').value
  })
  if ($('key').value && !remove) notice('已清空未保存的密钥，返回原标签后请重新输入。')
  if (remove) {
    drafts.delete(tab)
    panels.delete(tab)
    chatDrafts.delete(tab)
    modelTests.delete(tab)
    seatFeedback.delete(tab)
    readBySeat.delete(tab)
  } else if (state.room) {
    chatDrafts.set(tab,{selected:state.selected,code:state.room.code,text:$('text').value})
  }
  tab=id
  $('notice').hidden=true
  resetLogin()
  dirty=false
  requestNo++
  listBusy=false
  rooms=[]
  capacity=null
  $('roomError').hidden=true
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
  renderSeatRequest()
  const message=chatDrafts.get(tab)
  if (message && state.selected===message.selected && state.room?.code===message.code) $('text').value=message.text
  chatDrafts.delete(tab)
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
    $('decisionSeconds').value=draft.decisionSeconds
    for(const name of ['prompt','reaction']) $(name).value=draft[name]
    $('readChat').checked=draft.readChat
    dirty=true
    privacy()
  }
}
let reviewRows=[], journalRequest=0, scrollToReview=false
function reviewBill(closing) {
  const rows=closing?.轮末账单
  if (!rows?.length) return ''
  const rolls=rows.filter(x=>x.双骰?.length).map(x=>'第 '+x.席位+' 席加掷 '+x.双骰.map(pair=>pair.join(' + ')).join('，'))
  return '<details class="review-bill"><summary>决胜账单 · '+esc(closing.判胜依据)+'</summary>'+
    '<small>每人应交 '+esc(amount(closing.本轮生活费))+' 金币，现金和净资产均取扣费前数值。</small>'+
    '<div><table><thead><tr><th>席位</th><th>现金</th><th>净资产</th><th>实收租金</th><th>实付</th></tr></thead><tbody>'+
    rows.map(x=>'<tr><th scope="row">第 '+esc(x.席位)+' 席</th>'+
      [x.扣费前现金,x.扣费前净资产,x.实收租金,x.实付].map(n=>'<td>'+esc(amount(n))+'</td>').join('')+'</tr>').join('')+
    '</tbody></table></div>'+rolls.map(x=>'<p>'+esc(x)+'</p>').join('')+'</details>'
}
function renderReview(index) {
  const row=reviewRows[index]
  if (!row) return
  const {analysis:a}=row
  const section=(name,text)=>text?'<p><b>'+name+'</b>　'+esc(text)+'</p>':''
  const total=(name,n)=>'<div><small>'+name+'</small><strong>'+esc(Number.isFinite(n)?amount(n):'—')+'</strong></div>'
  update('reviewDetail','<div class="metrics">'+total('净资产',row.worth)+total('地产',row.plots)+total('收租',row.income)+total('付租',row.rent)+'</div>'+
    (a?section('胜负转折',a.turningPoint)+section('有效打法',a.strategy)+section('改进空间',a.improvement)+section('下一局',a.lesson):
      section('本地小结',row.tip))+reviewBill(row.closing)+'<small>'+esc(modes[row.mode] || '对局')+' · 成功防御 '+amount(row.defense)+' 次</small>')
}
async function loadJournal() {
  if (!$('journal').open || !state.selected) return
  const ticket=tab,owner=state.selected,request=++journalRequest
  try {
    const data=await invoke('journal')
    if (request!==journalRequest || tab!==ticket || state.selected!==owner || !$('journal').open) return
    const diff = data.server && data.server!==data.version
    const selected=reviewRows[$('reviewSelect')?.value]?.code
    reviewRows=data.history || []
    const picker=reviewRows.map((r,i)=>'<option value="'+i+'">'+(i===0?'最近 · ':'')+esc(r.code)+' · '+
      esc(r.rounds)+' 轮 · '+(r.forced?'提前结束':r.won?'获胜':'未获胜')+'</option>').join('')
    update('notes',(picker?'<div class="row wrap review-title"><h4>对局回看</h4><select id="reviewSelect" aria-label="选择要回看的对局">'+picker+'</select></div>'+
      '<div id="reviewDetail"></div>':'<p>这个账号还没有完成的对局。结算后可以在这里回看收支和打法。</p>')+
      (data.notes?'<details><summary>对局经验</summary><pre>'+esc(data.notes)+'</pre></details>':'')+
      '<div class="row wrap"><h4>百科 '+esc(data.entries)+' 条 · '+esc(data.edition)+'</h4><span class="spacer"></span>'+
      btn('open_journal','打开复盘目录','','compact')+'</div>'+
      (diff?'<p class="hint">当前游戏服与内置资料版本不同，结算以游戏服为准。</p>':'')+
      '<details><summary>近期更新与资料版本</summary><p class="hint">资料 '+esc(data.version)+' · 游戏服 '+esc(data.server || '未获取')+'</p>'+
      data.updates.map(x=>'<p><b>'+esc(x.number+' '+x.title)+'</b><br>'+esc(x.detail)+'</p>').join('')+'</details>')
    if (picker) {
      const field=$('reviewSelect')
      field.value=String(Math.max(0,reviewRows.findIndex(r=>r.code===(scrollToReview?state.room?.code:selected))))
      field.onchange=()=>renderReview(field.value)
      renderReview(field.value)
    }
    if (scrollToReview) {
      scrollToReview=false
      $('journal').scrollIntoView({block:'start'})
    }
    trackDesk()
  } catch(e) { if (request===journalRequest && tab===ticket && state.selected===owner) update('notes',esc(e.message)) }
}
$('journal').ontoggle=loadJournal

function notice(text) {
  clearTimeout(toastTimer)
  $('notice').textContent = text
  $('notice').hidden = false
  toastTimer = setTimeout(()=>$('notice').hidden = true,3400)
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
  const down = scroll && el.scrollTop + el.clientHeight >= el.scrollHeight-20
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
  $('promptEditor').hidden=local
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
    if (load && !$('modelPanel').hidden && state.saved.includes(id) && !catalogs.has(id)) void fetchModels()
  }
  privacy()
}
function privacy() {
  $('discard').hidden=$('draftDot').hidden=!dirty
  $('length').textContent = $('prompt').value.length+'/3000'
  $('dirty').textContent = dirty ? '未保存' : ''
  $('privacy').textContent = provider() === 'local' ?
    '本地策略按固定规则行动，无需密钥。接入模型后可以编辑玩法提示词。' :
    '接管会发送提示词、局面摘要'+($('readChat').checked?'和最近 12 条房间互动':'')+'。完赛后会发送关键轮次摘要生成复盘。测试会保存设定并请求一次，按用量计费。'
}
function fillSettings() {
  const c = state.config
  $('provider').value = c.provider
  $('prompt').value = c.prompt
  $('readChat').checked = c.readChat
  $('reaction').value = c.reaction
  $('decisionSeconds').value = String(c.decisionSeconds || 6)
  modelFields()
}
$('options').oninput = e => {
  modelTests.delete(tab)
  $('testReport').hidden=true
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
    prompt:$('prompt').value,readChat:$('readChat').checked,reaction:$('reaction').value,
    decisionSeconds:Number($('decisionSeconds').value)})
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
  revealPassword(false)
  $('loginError').hidden=true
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
function revealPassword(visible) {
  $('password').type=visible?'text':'password'
  $('reveal').setAttribute('aria-pressed',String(visible))
  $('reveal').title=visible?'隐藏密码':'显示密码'
  $('reveal').setAttribute('aria-label',$('reveal').title)
}
$('reveal').onclick=()=>revealPassword($('password').type==='password')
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
  if (state.connection !== 'online' || state.room || state.agent.active || state.resident.enabled || seatRequests.has(tab)) return
  if (listKey !== state.selected) {
    listMode = 'hall'; force = true; listKey = state.selected
    rooms=[]; roomFilter='all'; capacity=null
    renderRooms()
  }
  if (listBusy || (!force && Date.now() - lastList < 8500)) return
  lastList = Date.now()
  const n = ++requestNo, target=tab, mode=listMode
  listBusy=true
  $('rooms').setAttribute('aria-busy','true')
  if (!rooms.length) update('rooms','<div class="empty">正在查看'+(mode==='saves'?'存档':'可加入的房间')+'…</div>')
  try {
    const result=await invoke(mode,{capacity:true})
    if (n!==requestNo || tab!==target || state.room || state.connection!=='online' || state.resident.enabled) return
    rooms=Array.isArray(result)?result:result.rooms
    if (mode==='hall') capacity=result.capacity ?? null
    $('listError').hidden=true
    renderRooms()
  } catch(e) {
    if (n!==requestNo || tab!==target || state.room || state.resident.enabled) return
    if (!rooms.length) update('rooms','')
    $('listError').hidden=false
    setText('listError',(rooms.length?'保留上次结果。':'')+e.message+'，可点「刷新」重试。')
  } finally {
    if (n===requestNo) {
      listBusy=false
      $('rooms').setAttribute('aria-busy','false')
    }
  }
}
function renderCapacity() {
  const full=!!capacity && capacity.count>=capacity.limit
  const resident=state.resident.enabled
  flag($('capacity'),'hidden',!capacity || listMode==='saves' || resident)
  if (capacity) setText('capacity','已开 '+capacity.count+' / '+capacity.limit+' 间')
  flag($('fullHall'),'hidden',!full || resident || listMode==='saves')
  flag($('create'),'disabled',full || resident)
  flag($('practice'),'disabled',full || resident || seatRequests.get(tab)?.op==='practice')
}
function renderRooms() {
  const saves=listMode==='saves'
  renderCapacity()
  flag($('create'),'hidden',saves)
  $('practiceRow').hidden=saves || state.resident.enabled
  const rows=rooms.filter(o=>saves || roomFilter==='all' || (roomFilter==='mine'?o.member:
    !o.member && o.phase==='lobby' && o.count<8))
  $('hallTools').hidden=saves || !rooms.length || state.resident.enabled
  $('hallTools').querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(roomFilter===b.dataset.filter)))
  setText('roomCount',rows.length+' 个房间')
  $('hallTitle').textContent = saves ? '我的存档' : '房间列表'
  $('saves').textContent = saves ? '返回大厅' : '继续对局'
  update('rooms', rows.map(o => {
    const watch = !saves && !o.member && (o.phase !== 'lobby' || o.count>=8)
    const detail = saves ? '共 '+o.count+' 人' : '真人 '+o.humans+' · 人机 '+o.bots+' · 观战 '+o.watching
    return '<div class="room">'+picture(o.avatar)+'<div class="grow"><b>'+esc(o.host || '存档')+' · '+esc(o.code)+'</b><small>'+
      esc(modeTitle(o)+' · '+(phase[o.phase]||'')+(o.round?' 第 '+o.round+' 轮':'')+'　'+detail)+'</small></div>'+
      btn(saves?'resume':'join',saves?'恢复':watch?'观战':o.member?'返回':'加入',o.code)+'</div>'
  }).join('') || '<div class="empty">'+(saves?'暂无可恢复的对局':roomFilter!=='all' && rooms.length?'暂无符合条件的房间，可切换至「全部」。':
    capacity && capacity.count===capacity.limit?'没有可见房间。如果朋友已开私房，可以使用邀请链接。':'暂无可见房间，可以创建房间或使用邀请链接。')+'</div>')
}
const amount = n => Number(n || 0).toLocaleString('zh-CN')
function usageNote(u) {
  return [u.pending && u.pending+' 次请求中',u.unknown && u.unknown+' 次未返回用量，未计入'].filter(Boolean).join(' · ')
}
function renderUsage() {
  const {usage:u,session:s} = state.agent
  flag($('stats'),'hidden',!u.calls)
  flag($('serviceUsage'),'hidden',!s.calls)
  update('serviceUsage',icon('record')+'<strong>本标签用量</strong><span>'+amount(s.total)+' tokens · '+amount(s.calls)+' 次请求</span>'+
    '<small>自应用启动起，含模型测试。'+esc(usageNote(s))+'</small>')
  const box = (label,value) => '<div><small>'+label+'</small><strong>'+amount(value)+'</strong></div>'
  const groups=Object.entries(u.byPurpose || {})
  flag($('costs'),'hidden',!groups.length)
  update('costRows',groups.map(([name,g])=>'<tr><th scope="row">'+esc(name)+'</th>'+
    [g.calls,g.cancelled,g.unknown,g.total].map(n=>'<td>'+amount(n)+'</td>').join('')+'</tr>').join(''))
  update('usageTotal','<div class="metrics">'+box('本局已知 Token',u.total)+box('输入',u.input)+box('输出',u.output)+box('请求次数',u.calls)+'</div>'+
    '<small>输入含缓存 '+amount(u.cached)+(u.cancelled?' · 已取消 '+amount(u.cancelled)+' 次':'')+' · 输出含思考 '+amount(u.reasoning)+(usageNote(u)?' · '+usageNote(u):'')+'</small>')
}
// Keep existing messages mounted so a new chat or read receipt cannot replay
// them. Incremental packets only append new rows and trim the expired prefix.
let followOnReveal=false
function renderChats(r,appended) {
  const feed=$('chats'), scope=JSON.stringify([tab,state.selected,r.code])
  feed._html=undefined
  if (feed.dataset.scope!==scope) {
    feed.dataset.scope=scope
    feed.replaceChildren()
    appended=null
    followOnReveal=false
    const read=readBySeat.get(tab)
    lastRead=read && read.owner===state.selected && read.code===r.code ? read.seq : 0
    flag($('latestChat'),'hidden',true)
    flag($('unread'),'hidden',true)
  }
  if (!r.chats.length) {
    followOnReveal=false
    if (feed.textContent!=='还没有聊天消息') feed.textContent='还没有聊天消息'
    return
  }
  const pin=followOnReveal || feed.scrollTop+feed.clientHeight>=feed.scrollHeight-20
  if (!feed.children.length) feed.replaceChildren()
  let rows
  if (appended) {
    while (feed.firstElementChild && +feed.firstElementChild.dataset.seq<r.chats[0].seq) feed.firstElementChild.remove()
  } else {
    rows=new Map([...feed.children].map(p=>[Number(p.dataset.seq),p]))
    const visible=new Set(r.chats.map(m=>m.seq))
    for (const [seq,p] of rows) if (!visible.has(seq)) p.remove()
  }
  for (const x of appended || r.chats) {
    let row=rows?.get(x.seq)
    if (!row) {
      row=document.createElement('p')
      row.dataset.seq=x.seq
      const title=x.sticker?'表情 · ':x.emote?'动作 · ':''
      const art=x.emote?pose(x.piece,x.emote):picture(x.piece)
      row.innerHTML=art+'<b>'+esc(x.mine?'我':x.name)+'</b>　'+esc(title+x.text)+' <small></small>'
      feed.append(row)
    }
    const receipt=row.lastElementChild
    const label=x.modelSeen?'模型已读':!state.config.readChat?'读取关闭':''
    if (receipt.textContent!==label) receipt.textContent=label
  }
  followOnReveal=pin
  checkUnread()
}
let lastRead=0
function markRead() {
  lastRead=state?.room?.chats.at(-1)?.seq || 0
  if (state?.room) readBySeat.set(tab,{owner:state.selected,code:state.room.code,seq:lastRead})
  flag($('latestChat'),'hidden',true)
  flag($('unread'),'hidden',true)
}
function checkUnread() {
  const messages=state?.room?.chats
  if (!messages?.length) return
  const feed=$('chats'), desk=document.querySelector('.desk')
  const rect=feed.getBoundingClientRect(), visible=desk.getBoundingClientRect()
  const onScreen=rect.top<visible.bottom && rect.bottom>visible.top+50 && !document.hidden
  if (followOnReveal && onScreen) {
    followOnReveal=false
    feed.scrollTop=feed.scrollHeight
  }
  const atEnd=followOnReveal || feed.scrollHeight-feed.scrollTop-feed.clientHeight<24
  if (atEnd && onScreen && rect.bottom<=visible.bottom+4) return markRead()
  const newer=messages.filter(m=>m.seq>lastRead && !m.mine).length
  flag($('unread'),'hidden',!newer)
  flag($('latestChat'),'hidden',!newer || atEnd)
  if (newer) setText('unread',String(newer))
}
$('chats').addEventListener('scroll',checkUnread,{passive:true})
let scrollFrame=0
function trackDesk() {
  if (scrollFrame || !state?.room || !window.requestAnimationFrame) return
  scrollFrame=window.requestAnimationFrame(()=>{
    scrollFrame=0
    if (!state.room) return
    checkUnread()
    const nav=$('deskNav'), edge=nav.getBoundingClientRect().bottom+88
    let active='gamePanel'
    for (const id of ['analysis','conversation','journal']) {
      if (!$(id).hidden && $(id).getBoundingClientRect().top<=edge) active=id
    }
    const desk=document.querySelector('.desk')
    if ($('journal').open && desk.scrollHeight-desk.scrollTop-desk.clientHeight<8) active='journal'
    if (nav.dataset.active!==active) {
      nav.dataset.active=active
      for (const b of nav.querySelectorAll('button')) {
        if (b.dataset.show===active) b.setAttribute('aria-current','location')
        else b.removeAttribute('aria-current')
      }
    }
  })
}
document.querySelector('.desk').addEventListener?.('scroll',trackDesk,{passive:true})
function surfaceAction() {
  const r=state?.room
  if (!r?.options.length || document.activeElement===$('text') || document.querySelector('dialog[open]')) return
  const area=$('manual').getBoundingClientRect()
  const desk=document.querySelector('.desk')
  if (desk.scrollTop<8 && area.bottom>desk.getBoundingClientRect().bottom) {
    const available=desk.clientHeight-$('deskNav').offsetHeight-14
    const target=area.bottom-$('turnBar').getBoundingClientRect().top<=available?'turnBar':'manual'
    $(target).scrollIntoView({block:'start'})
  }
}
window.addEventListener?.('resize',()=>{ trackDesk(); surfaceAction() })
function latestChat() {
  const feed=$('chats')
  followOnReveal=false
  feed.scrollTop=feed.scrollHeight
  markRead()
}
$('latestChat').onclick=latestChat
function renderGestures(r) {
  const items=r.gestures || []
  if (!items.length || r.phase==='over') return update('gestures','')
  const me=r.players.find(p=>p.mine)
  const hint=r.canGesture?'点击发给同桌':r.paused?'游戏已暂停':me?.out?'本局已出局':me?.auto?'托管中':
    me?.current?'等其他玩家行动时可用':['opening','order','auction','ballot','settle'].includes(r.phase)?'当前阶段暂不可用':'请稍候'
  const cards=items.map(({item,label})=>{
    const special=item==='signature', title=esc((special?'招牌动作 · ':'')+label)
    return '<button type="button" data-op="emote" data-value="'+esc(item)+'" aria-label="'+title+'" title="'+title+'">'+
      pose(r.piece,item)+'<span>'+esc(label)+'</span></button>'
  })
  update('gestures','<div class="row"><b>棋子互动</b><small></small></div><div class="gesture-menu">'+cards.join('')+'</div>')
  const label=$('gestures').querySelector('small')
  if (label.textContent!==hint) label.textContent=hint
  for (const button of $('gestures').querySelectorAll('button')) flag(button,'disabled',!r.canGesture)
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
    (error || fallback?'<p class="'+(fallback==='无需模型判断'?'hint':'warn')+'">'+esc(error || fallback)+'</p>':'')+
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
      '<h4>可选操作</h4><ol>'+(choices || '本次仅判断是否互动')+'</ol><details><summary>完整局面快照</summary><pre>'+esc(JSON.stringify(board,null,2))+'</pre></details>')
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
  flag($('tradePanel'),'hidden',!trades.length)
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
    attr(b,'aria-expanded',+b.dataset.estateSeat===estateSeat)
  })
  flag($('estates'),'hidden',!estateSeat)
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
function renderRoom(r,prev) {
  const ai = state.agent, me = r.players.find(p=>p.mine), lobby = r.phase==='lobby'
  const online=state.connection==='online'
  const over=r.phase==='over'
  const playable=online && !r.paused && !over
  flag($('copyCode'),'hidden',!!r.private)
  flag($('leave'),'disabled',!online)
  flag($('quiet'),'hidden',!me || over || me.out)
  attr($('quiet'),'aria-pressed',ai.quiet)
  update('quiet',icon('silent')+(ai.quiet?'恢复互动':'本局静默'))
  flag($('actBadge'),'hidden',!playable || ai.active || !r.options.length)
  flag($('modelProblem'),'hidden',!ai.active || !ai.fallback)
  if (ai.fallback) setText('modelProblem',(ai.fallbackReason || '模型暂不可用')+'。'+
    (ai.retryMs==null?'本地策略已接替，请暂停接管并检查模型设置。':'本地策略已接替，稍后自动重试。'))
  flag($('hand'),'hidden',!r.mine || lobby || over || me?.out)
  if (!$('hand').hidden) {
    const {position,talent,die,hand}=r.mine
    const items=new Map()
    for (const name of hand) items.set(name,(items.get(name)||0)+1)
    update('hand','<div class="row wrap"><b>我的席位</b>'+[position,talent,die].filter(Boolean).map(v=>'<span>'+esc(v)+'</span>').join('')+
      (items.size?'<span class="hand-count">手牌 '+hand.length+'</span>':'')+'</div>'+
      (items.size?'<div class="row wrap item-list">'+[...items].map(([name,n])=>'<span>'+esc(name)+(n>1?' × '+n:'')+'</span>').join('')+'</div>':''))
  }
  flag($('settlement'),'hidden',!over || !me)
  if (over && me) {
    const rank=r.mine?.rank
    const owned=me.estates?.reduce((n,city)=>n+city.plots.length,0) || 0
    update('settlement','<div class="row wrap">'+picture(me.piece)+'<div class="grow"><h3>'+(rank?'本局第 '+rank+' 名':'本局结算')+
      '</h3><small>净资产 '+amount(me.worth)+' · 现金 '+amount(me.cash)+' · 地产 '+owned+' 块</small></div>'+
      '<button data-show="journal" class="compact">查看复盘 '+icon('right')+'</button></div>')
  }
  $('gamePanel').classList.toggle('lobby',lobby)
  setText('modeTitle',modeTitle(r.config))
  setText('turnLimit','每次操作 '+r.config.seconds+' 秒')
  flag($('ruleSettings'),'hidden',!lobby || !r.host || !online)
  setText('roomTitle',(r.private?'私房 ':'房间 ')+r.code)
  setText('round',lobby ? r.players.length+'/8 席' : '第 '+r.round+' 轮')
  flag($('upkeep'),'hidden',!r.turnUpkeep)
  setText('upkeep',r.turnUpkeep?(r.sharedFee?'轮末生活费 −':'生活费 −')+r.turnUpkeep.toLocaleString('zh-CN'):'')
  flag($('rentBoost'),'hidden',!r.rentBoostPct)
  setText('rentBoost',r.rentBoostPct?'租金 +'+r.rentBoostPct+'%':'')
  const editable=lobby && r.host && me && r.players.some(p=>p.bot)
  const editing=editable && r.players.find(p=>p.bot && p.seat===editSeat)
  if (!editing) editSeat=0
  update('players',r.players.map(p=>'<div class="player '+(p.mine?'mine ':'')+(p.current?'current':'')+'">'+(lobby?miniature(p.piece):picture(p.piece))+
    '<div class="grow"><b title="'+esc(p.name)+'">'+esc(p.name)+(p.mine?'（我）':'')+'</b><small>'+(lobby && p.pieceName && !p.bot?esc(p.pieceName)+' · ':'')+(p.out?'已出局':!p.online?'已离线':lobby?(p.piece<0?'选棋中':p.bot?'人机':'已就绪'):(p.auto?'托管 · ':'')+'现金 '+esc(p.cash)+' · 资产 '+esc(p.worth))+'</small>'+
    (lobby?'':estateButton(p))+'</div></div>').join(''))
  renderEstates(r)
  let stage = !me ? '<b>当前为观战席</b> '+(lobby ? btn('seat','申请上台') : '本局已开局，只有原参赛账号能继续行动。') : ''
  if (lobby && me) {
    const target=editing || me
    const controls=editable?'<select id="pickSeat" aria-label="为谁选角"><option value="0">本人</option>'+
      r.players.filter(p=>p.bot).map(p=>'<option value="'+esc(p.seat)+'" '+(editSeat===p.seat?'selected':'')+'>替 '+esc(p.name)+' 选角</option>').join('')+'</select>':''
    stage+='<div class="piece-bar"><b>棋子盒</b><span>'+esc(target.pieceName || '请选择')+'</span>'+
      '<small>'+state.pieces.length+' 款</small><span class="spacer"></span>'+controls+'</div>'+pieceGrid(target.piece,r)
    stage+='<p>'+(editing?'正在替人机选角，不会更改你的首选。':'手动选角会更新下局首选。')+'</p>'
  } else if (!lobby) {
    const collective=['opening','ballot','auction','settle'].includes(r.phase)
    const actor=collective?'全桌':me?.current?'轮到你':esc(r.turn || '等待行动')
    stage += '<b>'+(!online?'正在同步牌桌，操作已暂停':r.paused?esc(pauseReasons[r.pauseReason] || '游戏已暂停'):over?'本局结束'+(r.winners?.length?' · 获胜 '+esc(r.winners.join('、')):'') :
      actor+' · '+(phase[r.phase] || esc(r.phase)))+'</b>'
    if (r.finale) stage+='<p class="closing-note">'+esc(r.finale)+'</p>'
    if (r.quiz) {
      const q=r.quiz
      stage += '<div class="quiz-summary"><b>'+esc(q.level)+'</b>'+esc(q.topic)+' · '+esc(q.title)+'</div>'+
        '<div class="quiz-prompt">'+esc(q.prompt)+'</div><p>'+esc(q.stakes)+'</p>'
      if (!r.options.length && q.options.length) stage+='<p>'+esc(q.options.join('　'))+'</p>'
    } else if (r.card) stage += '<p>'+esc(r.card.filter(Boolean).join(' · '))+'</p>'
    if (r.trade) {
      const t=r.trade
      const bid=b=>'第 '+b.报价席位+' 席报价 · 我收 '+b.我收+' / 我付 '+b.我付+' · 税 '+(b.我方税 ?? 0)
      stage+='<p><b>收到报价 · 还剩 <span id="tradeSeconds"></span> 秒</b> · 第 '+esc(t.发起席位)+' 席发起'+(t.换地契约?' · 免税契约':'')+
        '<br>'+esc(bid(t.最新))+priceNote(t.最新)+(t.上次?'<br><small>上次 · '+esc(bid(t.上次))+priceNote(t.上次)+'</small>':'')+'</p>'
    }
  }
  update('stage',stage)
  flag($('stage'),'inert',!online)
  $('turnBar').classList.toggle('actionable',playable && !!r.options.length && !ai.active)
  renderTrades(r,me)
  setText('mode',!me?'观战中':me.out?'已出局':(ai.active?'接管中 · ':ai.paused?'已暂停 · ':'手动 · ')+(ai.fallback?'本地接替':ai.model || '本地策略'))
  setText('toggle',ai.active?(ai.afterMs?'结束交流':'暂停接管'):over?'交流已结束':ai.paused?'恢复接管':'开始接管')
  $('toggle').parentElement.classList.toggle('active',ai.active)
  flag($('toggle'),'hidden',!me || !ai.active && (over || me.out))
  let activity
  if (!online) activity='重连后等待最新状态'
  else if (!me) activity=lobby?'准备房有空位时可申请上台':'可以在房间内聊天'
  else if (me.auto) activity='当前席位由游戏托管'
  else if (over) activity=ai.active?'赛后交流 · 剩 '+Math.ceil(ai.afterMs/1000)+' 秒':'已结束，可查看本局复盘'
  else if (me.out) activity='可继续观战和聊天'
  else if (r.paused) activity='等待游戏继续'
  else if (ai.active) activity=(ai.deciding?'正在决策':lobby?'等待开局':'等待行动')+(ai.model?' · 已调用 '+ai.calls+' 次':'')
  else if (lobby) activity=r.host?'接管本席后，仍需由你点「房主开局」':'可以提前接管，等待房主开局'
  else activity=r.options.length?'请在倒计时结束前选择操作':'等待其他玩家行动'
  setText('activity',activity)
  flag($('toggle'),'disabled',!ai.active && (!me || me.out || me.auto || r.phase==='over' || me.piece < 0 || state.connection !== 'online'))
  update('owner', !online || !r.host || over ? '' : lobby ? (r.players.length<3?btn('fill','补人机至 3 席'):'')+btn('start','房主开局','','primary') :
    r.paused?btn('continue','继续游戏'):btn('pause','暂停全桌'))
  update('manual',manualMenu.render(playable && !ai.active ? r : null))
  flag($('analysis'),'hidden',!state.records.length)
  $('deskNav').querySelectorAll('[data-show="analysis"]').forEach(b=>flag(b,'hidden',!state.records.length))
  $('say').querySelectorAll('input,button').forEach(el=>flag(el,'disabled',!online))
  flag($('reactions'),'hidden',lobby || over || !me || me.out)
  if (prev?.records!==state.records) renderDecisions()
  if (!prev || prev.room?.chats!==r.chats || state.config.readChat!==prev.config.readChat) renderChats(r)
  if (!prev || prev.room?.gestures!==r.gestures || prev.room?.canGesture!==r.canGesture ||
      prev.room?.phase!==r.phase || prev.room?.paused!==r.paused || prev.room?.players!==r.players) renderGestures(r)
  update('events',state.events.map(e=>'<p><small>'+time(e.at)+'</small>　'+esc(e.text)+'</p>').join(''),true)
  update('history',(r.history || []).map(x=>'<p>'+esc(x)+'</p>').join(''),true)
  update('reactions',Number.isSafeInteger(r.piece) && r.piece>=0 ? Object.entries(state.stickers).map(([k,v])=>
    '<button data-op="sticker" data-value="'+esc(k)+'" title="'+esc(v)+'" aria-label="'+esc(v)+'" '+(r.canSticker?'':'disabled')+'>'+
    '<span>'+esc(v)+'</span><img src="art/sticker-'+r.piece+'.webp" alt=""></button>').join('') : '')
}
let receivedAt=0, clockTimer, edgeTimer
function drawClock() {
  clearTimeout(clockTimer)
  if (!state || closed || document.hidden) return
  const r=state.room, ai=state.agent, resident=state.resident
  const elapsed=Math.max(0,performance.now()-receivedAt)
  const live=state.connection==='online'
  const ms=r?.remainingMs
  const seconds=value=>Math.max(0,Math.ceil((value-elapsed)/1000))
  const left=seconds(ms)
  const ticking=live && r && !r.paused && Number.isFinite(ms)
  flag($('countdown'),'hidden',!ticking)
  if (ticking) {
    if (!$('actBadge').hidden) setText('actBadge',left?'待操作 · '+left+' 秒':'同步中')
    setText('countdown',left?left+' 秒':'同步中')
    $('countdown').classList.toggle('urgent',left<=5 && left>0 && r.options.length>0)
  }
  if (r?.trades?.length) {
    const remaining=t=>live && !r.paused?seconds(t.剩余秒数*1000):t.剩余秒数
    if (r.trade) setText('tradeSeconds',String(remaining(r.trade)))
    $('offers').querySelectorAll('small span').forEach((span,i)=>{
      const label=String(remaining(r.trades[i]))
      if (span.textContent!==label) span.textContent=label
    })
  }
  if (ai.active && ai.afterMs) setText('activity','赛后交流 · 剩 '+seconds(ai.afterMs)+' 秒')
  if (resident.enabled && !r) {
    const wait=seconds(resident.nextMs)
    setText('residentHint',resident.message+(wait>0?' · '+wait+' 秒后再扫描':'')+'。关闭常驻不会中断当前接管。')
    setText('residentHall',resident.message+(wait>0?' · '+wait+' 秒后再扫描':'')+'。关闭常驻后可手动选房。')
  }
  if (state.connection==='reconnecting') {
    const wait=seconds(state.reconnectMs)
    setText('networkMessage',wait?'网络已断开，'+wait+' 秒后自动重连':'正在连接并同步最新局面…')
    flag($('retry'),'disabled',!wait)
  }
  const activeMs=[ticking && ms,live && ai.active && ai.afterMs,live && resident.enabled && !r && resident.nextMs,
    !live && state.reconnectMs,live && !r?.paused && r?.trades?.length && r.trades[0].剩余秒数*1000].filter(t=>t>elapsed)
  if (activeMs.length) clockTimer=setTimeout(drawClock,Math.max(40,Math.min(...activeMs.map(t=>(t-elapsed)%1000))+15))
}
async function refresh(force=false) {
  const n = ++refresh.sequence
  const frame = await invoke('view',{stream:true,since:force?undefined:state?.cursor}).catch(e=>{
    if (e.message.includes('标签已关闭') && tab!=='main') {tab='main'; dirty=false; resetLogin(); catalogs.clear(); return invoke('view')}
    throw e
  })
  if (n !== refresh.sequence || closed) return
  const prev = state
  const data=applyView(prev,frame)
  receivedAt=performance.now()
  clearTimeout(edgeTimer)
  if (Number.isFinite(data.refreshMs) && data.refreshMs>0) {
    edgeTimer=setTimeout(()=>queueRefresh('view'),Math.min(2147483000,data.refreshMs+30))
  }
  if (prev?.room?.code!==data.room?.code || prev?.room?.rev!==data.room?.rev) editSeat=0
  state = data
  if (!prev || prev.connection==='online' && state.connection==='offline') resetLogin()
  if (prev?.tab!==state.tab || prev?.room?.code!==state.room?.code || prev?.selected!==state.selected || prev?.room?.phase==='lobby' && state.room?.phase!=='lobby') {
    estateSeat=0
    document.querySelector('.desk').scrollTop=0
  }
  if (prev?.tab!==state.tab) showPanel(panels.get(tab),false)
  if (prev?.tab!==state.tab || prev?.room?.code!==state.room?.code || prev?.selected!==state.selected) {
    manualMenu.reset()
    $('text').value=''
    $('context').open=false
    $('records').value=''
    shownRecord=fetchedRecord=null
    update('snapshot','')
    if (prev?.selected!==state.selected) {
      reviewRows=[]
      journalRequest++
      scrollToReview=false
      $('journal').open=false
      update('notes','')
      $('code').value=''
      flag($('listError'),'hidden',true)
      flag($('roomError'),'hidden',true)
    }
  }
  const busy=s=>s?.tabs.some(t=>t.code || t.resident || t.active)
  if (state.update && (data.update!==prev?.update || busy(state)!==busy(prev))) appUpdates.render(state.update)
  if(ruleDialog.open && (!state.room?.host || state.room.phase!=='lobby' || state.room.code!==editRules.code)) ruleDialog.close()
  const connected = state.connection==='online', r = state.room
  flag($('main'),'hidden',false)
  if (state.agent!==prev?.agent) renderUsage()
  if (!prev || state.config!==prev.config || state.connection!==prev.connection || state.resident!==prev.resident ||
    state.room?.code!==prev.room?.code || state.accounts!==prev.accounts || state.pieces!==prev.pieces) renderTabs()
  else if (state.tabs!==prev.tabs) renderTabList()
  flag($('journal'),'hidden',!state.selected)
  if (state.room?.phase==='over' && (prev?.room?.phase!=='over' ||
    state.records?.[0]?.trigger==='模型复盘' && state.records[0].status!==prev?.records?.[0]?.status)) loadJournal()
  if (prev?.resident.enabled!==state.resident.enabled || force) {
    $('hall').querySelectorAll('button,input').forEach(el=>flag(el,'disabled',state.resident.enabled))
    renderCapacity()
  }
  if (!r) {
    flag($('rooms'),'hidden',state.resident.enabled)
    flag($('invites'),'hidden',state.resident.enabled)
    flag($('hallTools'),'hidden',state.resident.enabled || listMode==='saves' || !rooms.length)
    flag($('practiceRow'),'hidden',state.resident.enabled || listMode==='saves')
  }
  setText('online',({online:state.slow?'网络较慢':'游戏在线',offline:'未登录',reconnecting:'正在重连',expired:'会话过期'})[state.connection] || '连接中')
  $('online').classList.toggle('live',connected)
  flag($('network'),'hidden',!['expired','reconnecting'].includes(state.connection) && !state.slow)
  flag($('retry'),'hidden',state.connection!=='reconnecting')
  if (state.connection!=='reconnecting') setText('networkMessage',state.connection==='expired'?'会话已过期，重新登录后可从「继续对局」返回。':
    state.slow?'网络较慢，已为操作预留更多时间。':'')
  if (!dirty && (force || JSON.stringify(prev?.config)!==JSON.stringify(state.config))) fillSettings()
  renderSidebar()
  setText('saving',state.resident.enabled?'常驻中，关闭常驻并暂停接管后可改模型及风格。':state.agent.active ? '暂停接管后可以修改设定。' : state.ephemeral?'临时模式 · 退出应用后需重新输入密钥。':'')
  const inRoom = !!r && state.connection !== 'expired'
  flag($('lounge'),'hidden',inRoom)
  flag($('table'),'hidden',!inRoom)
  flag($('deskNav'),'hidden',!inRoom)
  if (inRoom) {
    renderRoom(r,prev)
    trackDesk()
    if (r.options.length && (!prev?.room?.options.length || prev?.tab!==state.tab || prev.room.phase!==r.phase)) {
      window.requestAnimationFrame?.(surfaceAction)
    }
  }
  else {
    flag($('auth'),'hidden',connected || state.connection==='reconnecting')
    flag($('hall'),'hidden',!connected)
    shownRecord = fetchedRecord = null
    $('context').open = false
    $('records').value = ''
    update('snapshot','')
    const a = state.accounts.find(a=>a.id===state.selected)
    $('welcome').textContent = connected ? '你好，'+state.player : '准备好上桌了吗？'
    $('subtitle').textContent = connected && a ? serverName(a)+'　UID '+a.uid : '登录游戏账号，邀请一位 AI 桌友。'
    const mascot = fullBody(connected ? a?.avatar ?? 0 : 0)
    if ($('mascot').dataset.art !== mascot) {
      $('mascot').dataset.art=mascot
      $('mascot').src=mascot
    }
    if (!connected) {
      if (listKey!=null) {
        requestNo++
        listBusy=false
        attr($('rooms'),'aria-busy',false)
      }
      listKey = null
      renderLogin()
    } else {
      update('invites',state.invites.map(m=>'<div class="room"><div class="grow">'+esc(m.from)+' 邀请你'+(m.watch?'观战':'入座')+'</div>'+btn('join','接受邀请',m.code)+'</div>').join(''))
      if (!loading || force) void list(!!prev?.room || !!prev?.resident.enabled || prev?.connection!=='online')
    }
  }
  drawClock()
}
refresh.sequence = 0
async function run(fn) {
  if (loading) return
  loading = true
  try { await fn() }
  catch(e) { notice(e.message) }
  finally { loading = false; if (queued) queueRefresh(queued) }
}
// The game socket serializes commands for one seat. A slow login or a room
// acknowledgement must not lock other seats out of their own timed turns.
function renderSeatRequest() {
  const active=seatRequests.get(tab), message=seatFeedback.get(tab)
  const pendingLogin=active?.op==='login'
  flag($('signIn'),'disabled',pendingLogin)
  setText('signInLabel',pendingLogin?'正在连接…':'登录并查看房间')
  renderCapacity()
  setText('practice',active?.op==='practice'?'准备中…':'准备练习')
  flag($('closeTab'),'disabled',!!active || !!state.room || state.resident.enabled)
  attr($('lounge'),'aria-busy',!!active)
  attr($('gamePanel'),'aria-busy',!!active)
  flag($('auth'),'inert',!!active)
  flag($('hall'),'inert',!!active)
  flag($('manual'),'inert',!!active)
  if (message) {
    seatFeedback.delete(tab)
    if (message.op==='login' && !state.room && state.connection!=='online') {
      $('loginError').hidden=false
      setText('loginError',message.text)
      $('password').focus()
    } else if (['join','create','practice','resume'].includes(message.op) && !state.room && state.connection==='online' && message.failed) {
      setText('roomError',message.text)
      $('roomError').hidden=false
    } else notice(message.text)
  }
  renderTabList()
}
async function requestSeat(op,args={}) {
  const target=tab
  if (seatRequests.has(target)) return
  $('roomError').hidden=true
  const label=({login:'连接中',switch:'连接中',forget:'移除中',join:'加入中',resume:'恢复中',practice:'准备中',create:'建房中',leave:'离房中'})[op] || '提交中'
  seatRequests.set(target,{op,label})
  renderSeatRequest()
  try {
    await flushTuning()
    const result=await invoke(op,{...args,tab:target})
    if (op==='forget' && !result.revoked) seatFeedback.set(target,{op,text:'本机记录已删除，但服务端会话未能撤销'})
    if (op==='join' && !result.room?.seated) seatFeedback.set(target,{op,text:'房间已开局或已满，当前为观战席'})
    if (tab!==target || state.tab!==target) return
    if (['login','switch','forget'].includes(op)) resetLogin()
    if (['join','resume','practice','create','leave','disconnect'].includes(op)) $('code').value=$('text').value=''
  } catch(e) { seatFeedback.set(target,{op,text:e.message,failed:true}) }
  finally {
    seatRequests.delete(target)
    if (tab===target && state.tab===target) renderSeatRequest()
    else renderTabList()
    queueRefresh('view')
  }
}
async function operation(op,args) {
  await flushTuning()
  try { await invoke(op,args) }
  catch(e) { await refresh(true).catch(()=>{}); throw e }
  await refresh(true)
}
function form(id,fn) {
  $(id).onsubmit = e => { e.preventDefault(); run(fn) }
}
form('options',async()=>{ await save(); notice('玩家设定已保存') })
form('login',()=>{
  if (seatRequests.has(tab)) return
  const password = $('password').value
  $('password').value = ''
  revealPassword(false)
  $('loginError').hidden=true
  const address = $('server').value.trim()
  const server = address===defaultServer() ? 'online' : address
  void requestSeat('login',{server,name:$('name').value.trim(),password})
})
form('join',()=>{ void requestSeat('join',{code:$('code').value.trim()}) })
// Do not hold the renderer's gameplay lock for chat or model tests. Tie
// completions to their original seat, even when switching tabs mid-request.
async function sendInteraction(op,args) {
  const target=tab, code=state.room?.code, owner=state.selected
  if (!code) return
  const current=()=>tab===target && state.selected===owner && state.room?.code===code
  try {
    await invoke(op,{...args,code})
    if (op==='say') {
      if (current() && $('text').value===args.text) $('text').value=''
      const draft=chatDrafts.get(target)
      if (draft?.selected===owner && draft.code===code && draft.text===args.text) chatDrafts.delete(target)
    }
    if (current()) queueRefresh('view')
  } catch(e) { if (current()) notice(e.message) }
}
$('say').onsubmit=e=>{
  e.preventDefault()
  if ($('text').value.trim()) void sendInteraction('say',{text:$('text').value})
}
async function testModel() {
  const target=tab
  const test={pending:true,message:'正在测试，可以继续游戏或切换标签。'}
  modelTests.set(target,test)
  renderSidebar()
  try {
    const report=await invoke('test')
    test.message=report.message
  } catch(e) {
    test.error=!test.cancelled
    test.message=test.cancelled?'已取消测试。服务商未返回的用量仍可能计费。':e.message
  } finally {
    test.pending=false
    if (tab===target) queueRefresh('view')
  }
}
function jumpTo(id) {
  if (id==='journal') {
    scrollToReview=true
    if ($('journal').open) void loadJournal()
    else $('journal').open=true
  }
  if (id==='conversation') latestChat()
  const target=id==='gamePanel' && state.room?.options.length ? $('manual') : $(id)
  target.scrollIntoView({block:'start'})
  if (id==='conversation') $('text').focus({preventScroll:true})
  trackDesk()
}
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
  if (b.dataset.panel) return showPanel(b.dataset.panel)
  if (b.dataset.show) return jumpTo(b.dataset.show)
  if (b.dataset.filter) {
    roomFilter=b.dataset.filter
    renderRooms()
    return
  }
  if (b.dataset.talent!==undefined || b.dataset.group || b.dataset.risk!==undefined) {
    manualMenu.select(b.dataset)
    update('manual',manualMenu.render(state.room))
    const selector=b.dataset.risk!==undefined ? (b.dataset.risk==='0'?'[data-risk]':'.risk-confirm button') :
      b.dataset.talent!==undefined ? '[data-talent][aria-pressed="true"]' : '[data-group][aria-pressed="true"]'
    $('manual').querySelector(selector)?.focus({preventScroll:true})
    return
  }
  if (op==='sticker') return sendInteraction(op,{sticker:value})
  if (op==='emote') return sendInteraction(op,{item:value,rev:state.room?.rev})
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
    const target=tab
    invoke('stop').then(()=>{if (tab===target) queueRefresh('view')}).catch(e=>notice(e.message))
    return
  }
  run(async()=>{
    if (op) {
      if (op === 'relogin') return resetLogin(state.accounts.find(a=>a.id===value))
      if (op === 'forget') {
        if (!confirm('从本机移除该账号并撤销本次登录会话？')) return
        return void requestSeat(op,{id:value})
      }
      if (op === 'act') {
        const [code,rev,choice] = value.split('/')
        const selected=state.room?.options.find(o=>o.choice===+choice)
        if (!selected || state.room.code!==code || state.room.rev!==+rev) throw Error('局面已更新，请重新选择')
        return void requestSeat(op,{code,rev:+rev,choice:+choice,label:selected.label})
      }
      const args = {switch:{id:value},piece:{piece:+value,code:state.room?.code,rev:state.room?.rev,botSeat:editSeat || undefined},join:{code:value},resume:{code:value}}
      return void requestSeat(op,args[op] || {code:state.room?.code})
    }
    switch (b.id) {
      case 'addTab': return changeTab((await invoke('new_tab')).id)
      case 'retry': return operation('retry')
      case 'discard':
        drafts.delete(tab)
        dirty=false
        catalogs.clear()
        fillSettings()
        notice('已恢复保存的设定')
        break
      case 'practice': return void requestSeat('practice')
      case 'quiet':
        await operation('quiet',{code:state.room.code,enabled:!state.agent.quiet})
        notice(state.agent.quiet?'本局自动互动已暂停，仍可手动发言':'已恢复原有互动频率')
        break
      case 'copyCode':
        await invoke('copy_code',{code:state.room.code})
        notice('已复制房间号')
        break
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
        void fetchModels()
        notice('已独立复制，可在当前标签单独更换')
        break
      case 'reloadModels': void fetchModels(); break
      case 'test':
        if (modelTests.get(tab)?.pending) {
          modelTests.get(tab).cancelled=true
          await invoke('cancel_test')
          break
        }
        await save()
        void testModel()
        break
      case 'clearKey':
        if (confirm('删除当前服务商的原密钥并保存其他设定？')) { await save(true); notice('已移除密钥') }
        break
      case 'refresh': void list(true); break
      case 'saves':
        if (listBusy) { notice('正在读取列表，请稍候'); break }
        listMode=listMode==='hall'?'saves':'hall'
        $('roomError').hidden=true
        rooms=[]
        $('practiceRow').hidden=listMode==='saves'
        renderRooms()
        void list(true)
        break
      case 'leave':
        if (state.room.owner && state.room.phase === 'lobby' && !confirm('房主离开准备房会解散房间，确认离开？')) return
        return void requestSeat('leave',{code:state.room.code})
      case 'toggle': {
        const code = state.room.code
        if (dirty) { showPanel('model'); await save() }
        const {provider:id,endpoints} = state.config
        if (id!=='local' && !state.saved.includes(id) && !allowsNoKey(id,endpoints[id])) {
          showPanel('model')
          $('key').focus()
          throw Error('请先填写并保存 API 密钥')
        }
        await operation('auto',{code})
        showPanel('controls')
        break
      }
      case 'shutdown':
        if (state?.tabs.some(t=>t.code || t.resident) && !confirm('将停止所有账号的常驻和接管，并断开所有游戏连接。确认关闭？')) return
        await flushTuning()
        await invoke('shutdown')
    }
  })
})
// A chat receipt and a background player's status do not require rebuilding
// the current player's board or form. Never apply a late reply to a new tab.
let queued='', refreshing=false, failures=0
async function queueRefresh(kind) {
  if (closed || document.hidden) return
  queued=queued && queued!==kind?'view':kind
  if (loading || refreshing) return
  refreshing=true
  try {
    while (queued && !loading && !document.hidden) {
      const next=queued, current=state
      queued=''
      if (next==='chat' && current?.room) {
        const r=current.room
        const incoming=await invoke('chat_view',{after:r.chats.at(-1)?.seq})
        if (state!==current || current.tab!==tab) continue
        if (incoming.code!==r.code || incoming.rev!==r.rev || incoming.selected!==current.selected) {
          queued='view'
          continue
        }
        r.chats=r.chats.filter(x=>x.seq>=incoming.first).concat(incoming.chats)
        renderChats(r,incoming.chats)
      } else if (next==='tabs' && current) {
        const tabs=await invoke('tabs')
        if (state!==current || current.tab!==tab) continue
        if (JSON.stringify(tabs)!==JSON.stringify(current.tabs)) {
          state.tabs=tabs
          renderTabList()
        }
      } else await refresh()
      failures=0
    }
  } catch(e) {
    if (++failures===3) notice('暂时无法刷新，正在重试。'+e.message)
    setTimeout(()=>queueRefresh('view'),Math.min(4000,500*failures))
  } finally { refreshing=false }
}
try {
  const subscribed=!!window.friends.onChange
  window.friends.onChange?.(changes=>{
    if (document.hidden) return
    if (changes.update) appUpdates.status()
    const others=Object.keys(changes).filter(id=>id!==tab && id!=='update')
    if (changes[tab]) queueRefresh(changes[tab])
    // A chat on the current table may arrive in the same batch as a timed
    // turn elsewhere. Don't leave that alert until the next reconciliation.
    if (changes[tab]!=='view' && others.some(id=>!changes[tab] || changes[id]==='view' ||
      state?.tabs.find(t=>t.id===id)?.code!==state?.room?.code)) queueRefresh('tabs')
  })
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) { queueRefresh('view'); appUpdates.status() }
    else { clearTimeout(clockTimer); clearTimeout(edgeTimer) }
  })
  await refresh(true)
  if (!state.update) appUpdates.status()
  function reconcile() {
    if (closed) return
    queueRefresh('view')
    setTimeout(reconcile,subscribed?20000:800)
  }
  setTimeout(reconcile,subscribed?20000:800)
  if (subscribed) setInterval(()=>{
    if (!document.hidden && !loading && !state?.room && state?.connection==='online') list().catch(e=>notice(e.message))
  },10000)
} catch(e) { fatal(e.message+'。请退出并重新打开糕糕的AI朋友们。') }
