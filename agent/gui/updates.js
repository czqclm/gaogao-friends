const $ = id => document.getElementById(id)
const stages = {
  idle:'尚未检查更新', checking:'正在检查更新…', current:'已是最新版本',
  available:'发现新版本', downloading:'正在下载', ready:'已下载，等待安装',
  error:'更新遇到问题', installing:'正在安装…'
}

export function setupUpdates(hasPlayers) {
  const dialog = $('updateDialog')
  let current = {}, running = false, sequence = 0
  function render(data) {
    current = data
    if (data.preview) {
      $('updateBadge').textContent='体验版'
      $('currentVersion').textContent='基于 v'+data.version
      $('updateTitle').textContent='本地体验版'
      $('updateStage').textContent='体验版使用独立的数据目录'
      $('updateMessage').textContent='账号、密钥、设置和复盘与正式版分开保存。体验版不会自动更新。'
      $('autoUpdate').parentElement.hidden=$('autoHelp').hidden=$('checkUpdate').parentElement.hidden=true
      $('updates').title='关于体验版'
      return
    }
    const {stage,version,latest,message,automatic,percent} = data
    const ready = stage==='ready', available = stage==='available', downloading = stage==='downloading'
    const busy = ['checking','installing','downloading'].includes(stage)
    const progress = Math.min(100, Math.max(0, Math.round(Number(percent)||0)))
    const newer = latest && latest!==version && (available || downloading || ready)
    const label = (stages[stage] || stages.idle)+(newer?' · v'+latest:'')+(downloading?' · '+progress+'%':'')
    $('currentVersion').textContent = version ? '当前版本 v'+version : '正在读取版本…'
    $('updateStage').textContent = label
    $('updateStage').classList.toggle('warn',stage==='error')
    $('updateMessage').textContent = ready && hasPlayers() ? '仍有标签在对局中或开启了常驻。请先离房并关闭常驻，才能重启安装。' : message || ''
    $('updateBadge').textContent = ready?'安装更新':available?'有新版本':downloading?'下载 '+progress+'%':version?'v'+version:'检查更新'
    $('updates').classList.toggle('highlight',ready || available || downloading)
    $('updates').title = '客户端更新 · '+label
    $('progress').hidden = !downloading
    $('progress').value = progress
    $('autoUpdate').checked = !!automatic
    $('autoUpdate').disabled = stage==='installing' || running
    $('autoHelp').textContent = automatic ? '应用会从 GitHub 自动检查并下载更新，空闲退出时安装。' : '已关闭自动更新。可以手动检查、下载并安装新版本。'
    $('checkUpdate').disabled = busy || running || ready
    $('checkUpdate').textContent = stage==='checking'?'正在检查…':'检查更新'
    $('installUpdate').hidden = !(available || ready)
    $('installUpdate').disabled = running || ready && hasPlayers()
    $('installUpdate').textContent = ready ? '安装并重启' : '下载更新'
  }
  // Checks and downloads may hold their IPC request until completion. Keep
  // accepting progress while ignoring stale status replies across actions.
  async function status() {
    const id=sequence
    try {
      const data=await window.friends.invoke('update_status',{})
      if (id===sequence) render(data)
    } catch(e) {
      if (!running && id===sequence) render({...current,stage:'error',message:e.message})
    }
  }
  async function request(op,args={}) {
    if (running) return
    running=true
    sequence++
    render(op==='check_update'?{...current,stage:'checking',message:''}:current)
    try {
      current=await window.friends.invoke(op,args)
    } catch(e) {
      current={...current,stage:'error',message:e.message}
    } finally {
      sequence++
      running=false
      render(current)
    }
  }
  $('updates').onclick = () => { dialog.showModal(); return status() }
  $('closeUpdates').onclick = () => dialog.close()
  $('autoUpdate').onchange = () => request('auto_update',{enabled:$('autoUpdate').checked})
  $('checkUpdate').onclick = () => request('check_update')
  $('installUpdate').onclick = () => {
    if (current.stage==='ready' && (hasPlayers() || !confirm('现在安装并重启应用？未保存的设定将丢失。'))) return
    return request('install_update')
  }
  return {render,status}
}
