import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setImmediate as flush} from 'node:timers/promises'
import {Settings} from '../agent/settings.mjs'
import {Fleet} from '../agent/fleet.mjs'

async function renderer(t) {
  const dir=mkdtempSync(join(tmpdir(),'friends-tabs-'))
  const settings=new Settings(dir)
  const other=settings.addTab()
  const fleet=new Fleet(settings)
  const html=readFileSync(new URL('../agent/gui/index.html',import.meta.url),'utf8')
  const fields={}, events={}, login=Promise.withResolvers(), requests=[], ipc=[]
  for (const [,id] of html.matchAll(/ id="([^"]+)"/g)) fields[id]={
    dataset:{},value:'',style:{setProperty(){}},classList:{toggle(){}},addEventListener(){},
    setAttribute(){},checkValidity:()=>true,querySelectorAll:()=>[],focus(){}
  }
  const press=async key=>{
    events.keydown({key,ctrlKey:true,preventDefault(){}})
    await flush()
  }
  globalThis.document={images:[],getElementById:id=>fields[id],
    querySelector:selector=>selector==='dialog[open]'?null:{},
    addEventListener:(event,handler)=>{events[event]=handler}}
  globalThis.window={friends:{onChange:fn=>{events.update=fn},invoke:async(op,args)=>{
    ipc.push(op)
    if (op==='update_status') return {stage:'idle'}
    if (op==='login') {requests.push(args.tab);return login.promise}
    const value=await fleet.invoke(op,args)
    return structuredClone(op==='view'?{...value,update:{stage:'idle'}}:value)
  }}}
  t.after(()=>{
    delete globalThis.document
    delete globalThis.window
    rmSync(dir,{recursive:true,force:true})
  })
  t.mock.timers.enable({apis:['setTimeout','setInterval']})
  await import('../agent/gui/app.js?case='+encodeURIComponent(t.name))
  assert.equal(fields.fatal.textContent,undefined)
  return {fields,events,login,requests,ipc,press,other}
}

test('a delayed login and its feedback stay on the original tab, including keyboard switching',async t=>{
  const {fields,login,requests,other,press}=await renderer(t)
  fields.name.value='一号'
  fields.password.value='secret'
  fields.login.onsubmit({preventDefault(){}})
  await flush()
  assert(fields.signIn.disabled)
  assert.equal(fields.password.value,'')
  await press('2')
  assert.equal(fields.signIn.disabled,false)
  assert.equal(fields.name.value,'')
  assert.match(fields.tabs.innerHTML,/连接中/)
  fields.name.value='二号'
  fields.password.value='other'
  login.reject(Error('登录失败，请重试'))
  await flush()
  assert.deepEqual(requests,['main'])
  assert.equal(fields.name.value,'二号')
  assert.equal(fields.password.value,'other')
  assert(fields.loginError.hidden)
  assert.match(fields.tabs.innerHTML,/查看提示/)
  assert(fields.tabs.innerHTML.includes(other.id))
  await press('1')
  assert.equal(fields.password.value,'')
  assert.equal(fields.loginError.hidden,false)
  assert.match(fields.loginError.textContent,/登录失败/)
  assert(!fields.auth.inert)
})

test('an idle window reconciles infrequently, hidden windows defer all reads and refresh once on return',async t=>{
  const {events,ipc,other}=await renderer(t)
  assert.deepEqual(ipc,['view'])
  t.mock.timers.tick(19999)
  await flush()
  assert.deepEqual(ipc,['view'])
  t.mock.timers.tick(1)
  await flush()
  assert.deepEqual(ipc,['view','view'])
  ipc.length=0
  events.update({[other.id]:'chat'})
  await flush()
  assert.deepEqual(ipc,['tabs'])
  ipc.length=0
  document.hidden=true
  events.visibilitychange()
  t.mock.timers.tick(60000)
  for(let i=0;i<500;i++) events.update({main:'view',[other.id]:'chat'})
  await flush()
  assert.deepEqual(ipc,[])
  document.hidden=false
  events.visibilitychange()
  await flush()
  assert.deepEqual(ipc,['view','update_status'])
})
