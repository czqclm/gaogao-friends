import { app, BrowserWindow, clipboard, dialog, Menu, Tray, ipcMain, safeStorage, shell, nativeImage, session } from 'electron'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync, mkdtempSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Settings, writePrivate } from '../agent/settings.mjs'
import { Fleet } from '../agent/fleet.mjs'
import { Updater } from './updates.mjs'
import { install } from './install.mjs'
import { ViewStream } from '../agent/gui/frames.js'
import manifest from '../package.json' with {type:'json'}

const smoke=process.argv.includes('--smoke-test')
const preview=app.isPackaged && manifest.channel==='preview'
const title=preview?'糕糕的AI朋友们体验版':'糕糕的AI朋友们'
const root=join(import.meta.dirname,'..','agent','gui')
const page=pathToFileURL(join(root,'index.html')).href
const operations=new Set(('view tabs new_tab close_tab copy_key accounts login switch disconnect forget configure models test cancel_test tune '+
  'pieces usage journal open_journal decision resident stop pause_agent hall saves create practice join resume leave piece seat fill start pause continue rules auto act observe say sticker emote chat_view retry quiet').split(' '))
app.setName(title)
if (preview) app.setPath('userData',join(app.getPath('appData'),title))
if (smoke) app.setPath('userData',mkdtempSync(join(tmpdir(),'friends-smoke-')))
let window, tray, fleet, updater, quitting=false, applying=false
const occupied=()=>[...fleet.slots.values()].some(s=>s.busy || s.c?.room || s.pilot?.active || s.pilot?.job || s.resident.enabled || s.session.pending)
function show() {
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}
function quit() {
  quitting=true
  fleet?.disconnect()
  app.quit()
}
async function applyUpdate(restart) {
  if (applying||occupied()) throw Error('请先结束所有对局、常驻和进行中的请求')
  applying=true
  try {
    const state=await updater.start()
    if (state.stage!=='installing') return state
    if (restart && process.platform!=='win32') {
      if (process.platform==='linux') app.relaunch({execPath:process.env.APPIMAGE,args:[]})
      else app.relaunch()
    }
    if (restart) quit()
    return state
  } finally { applying=false }
}

async function launch() {
  const data=app.getPath('userData')
  const pref=join(data,'auto-update')
  const dir=join(data,'updates')
  const automatic=!preview && (!existsSync(pref) || readFileSync(pref,'utf8')==='on')
  const enabled=app.isPackaged && !smoke && !preview
  fleet=new Fleet(new Settings(data,smoke?null:safeStorage))
  const stream=new ViewStream()
  // The renderer requests data for its current tab. Only send invalidations
  // across this channel, never room data, keys or IPC events.
  const changes=new Map()
  let flush
  fleet.changed=(id,kind='view')=>{
    if (changes.get(id)!=='view') changes.set(id,kind)
    if (flush) return
    flush=setTimeout(()=>{
      flush=null
      if (!quitting && window && !window.isDestroyed() && window.webContents.getURL()===page) {
        window.webContents.send('friends:changed',Object.fromEntries(changes))
      }
      changes.clear()
    },kind==='chat'?24:55)
  }
  fleet.openJournal=async path=>{
    if (dirname(path)!==join(data,'history') || await shell.openPath(path)) throw Error('无法打开复盘目录')
  }
  updater=new Updater({dir,enabled,version:app.getVersion(),automatic,
    notify:()=>fleet.changed('update','update'),
    install:(file,info)=>install(file,info,!quitting)})
  if (preview) updater.state.preview=true
  if (enabled) {
    for (const folder of existsSync(dir)?readdirSync(dir):[]) {
      if (/^\d+\.\d+\.\d+$/.test(folder) && folder===app.getVersion()) {
        try { rmSync(join(dir,folder),{recursive:true,force:true}) } catch {}
      }
    }
    const check=()=>{if (updater.state.automatic && !quitting) void updater.check()}
    setTimeout(check,3500).unref()
    setInterval(check,6*3600000).unref()
  }
  ipcMain.handle('friends',async(event,op,args)=>{
    try {
      if (event.senderFrame!==window.webContents.mainFrame || event.senderFrame.url!==page || !args || typeof args!=='object') throw Error('不允许的来源')
      if (op==='update_status') return {ok:true,data:updater.state}
      if (preview && ['auto_update','check_update','install_update'].includes(op)) return {ok:true,data:updater.state}
      if (applying || quitting) throw Error('正在退出')
      if (op==='shutdown') { setImmediate(()=>app.quit()); return {ok:true} }
      if (op==='copy_code') {
        const room=fleet.slots.get(args.tab)?.c?.room
        if (!room || room.private || room.code!==args.code) throw Error('请在公开房间复制当前房间号')
        clipboard.writeText(room.code)
        return {ok:true}
      }
      if (op==='auto_update') {
        writePrivate(pref,args.enabled?'on':'off')
        updater.state.automatic=!!args.enabled
        if (args.enabled) void updater.check()
        return {ok:true,data:updater.state}
      }
      if (op==='check_update') return {ok:true,data:await updater.check()}
      if (op==='install_update') return {ok:true,data:updater.state.stage==='ready'?await applyUpdate(true):await updater.start()}
      if (!operations.has(op)) throw Error('未知的客户端操作')
      delete args.automatic
      let result=await fleet.invoke(op,args)
      if (op==='view') {
        result.update=updater.state
        if (args.stream===true) result=stream.send(result,args.since)
      }
      return {ok:true,data:result}
    } catch(e) {return {ok:false,message:e.message||'操作未完成'}}
  })
  session.defaultSession.setPermissionRequestHandler((_wc,_p,respond)=>respond(false))
  session.defaultSession.setPermissionCheckHandler(()=>false)
  const icon=nativeImage.createFromPath(join(root,'icon.png'))
  window=new BrowserWindow({title,width:1320,height:910,minWidth:840,minHeight:570,show:false,icon,autoHideMenuBar:true,
    webPreferences:{preload:join(import.meta.dirname,'preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true,webviewTag:false}})
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  window.webContents.on('will-navigate',event=>event.preventDefault())
  window.on('close',event=>{if(!quitting && tray) {event.preventDefault();window.hide()}})
  if (!smoke) {
    try {
      tray=new Tray(icon.resize({width:20,height:20}))
      tray.setToolTip(title)
      tray.setContextMenu(Menu.buildFromTemplate([{label:'打开'+title,click:show},{label:'退出',click:()=>app.quit()}]))
      tray.on('click',show)
    } catch {tray=null}
  }
  await window.loadURL(page)
  if (smoke) {
    const ok=await window.webContents.executeJavaScript(`(async()=>{
      const view=await window.friends.invoke("view")
      // Check the packed WebP files with the same decoder used by the UI.
      for (const [kind,w,h] of [['idle',640,160],['avatar',112,112],['piece',400,400],['sticker',576,384],['gesture',448,560]]) {
        await Promise.all(view.pieces.map(async(_,n)=>{
          const img=new Image()
          img.src='art/'+kind+'-'+n+'.webp'
          await img.decode()
          if (img.naturalWidth!==w || img.naturalHeight!==h) throw Error('Unexpected image dimensions: '+kind+' '+n)
        }))
      }
      const visible=id=>!document.getElementById(id).hidden
      document.getElementById('showModel').click()
      const model=visible('modelPanel') && document.getElementById('provider').value==='local'
      document.getElementById('showControls').click()
      return model && visible('main') && visible('controlPanel') && !visible('modelPanel') && !visible('fatal') &&
        view.tabs.length===1 && view.pieces.length===view.signatures.length && view.pieces.length>=32 && !!document.getElementById('updates') && !window.require
    })()`)
    console.log('Desktop smoke test:',ok?'OK':'Failed')
    return app.exit(ok?0:1)
  }
  show()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',show)
  app.on('activate',show)
  app.on('window-all-closed',()=>app.quit())
  app.on('before-quit',event=>{
    if (quitting) return
    if (applying) { event.preventDefault(); return }
    if (updater?.state.automatic && updater.state.stage==='ready' && !occupied()) {
      event.preventDefault()
      quitting=true
      void applyUpdate(false).finally(quit)
      return
    }
    quitting=true
    fleet?.disconnect()
  })
  if (smoke) setTimeout(()=>app.exit(2),30000).unref()
  app.whenReady().then(launch).catch(()=>{
    if (!smoke) dialog.showErrorBox(title,'无法启动，请检查本机用户数据目录、系统密钥环或重新安装。')
    app.exit(1)
  })
}
