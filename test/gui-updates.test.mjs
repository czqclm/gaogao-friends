import test from 'node:test'
import assert from 'node:assert/strict'
import { setupUpdates } from '../agent/gui/updates.js'

// Exercise the renderer against the isolated preload API. No updater network
// requests, OS dialogs or Electron processes are required for these tests.
function view(t, invoke) {
  const dom = {}
  globalThis.document = {getElementById:id=>dom[id] ??= {classList:{toggle() {}}}}
  globalThis.window = {friends:{invoke}}
  globalThis.confirm = ()=>true
  t.after(()=>{
    delete globalThis.document
    delete globalThis.window
    delete globalThis.confirm
  })
  const players = {busy:false}
  return {dom,players,...setupUpdates(()=>players.busy)}
}

const initial = {version:'1.0.0',automatic:true,stage:'idle'}
const next = {...initial,latest:'1.1.0',stage:'available'}
test('the isolated preview explains its data directory and hides release controls',t=>{
  const {dom,render,players}=view(t,()=>assert.fail('preview contacted update service'))
  players.busy=true
  dom.autoUpdate.parentElement={}
  dom.checkUpdate.parentElement={}
  render({...initial,automatic:false,preview:true})
  assert.equal(dom.updateBadge.textContent,'体验版')
  assert.match(dom.updateMessage.textContent,/分开保存/)
  assert(dom.autoUpdate.parentElement.hidden && dom.checkUpdate.parentElement.hidden)
})

test('automatic downloads show progress before the check resolves, and defer installation while playing', async t=>{
  const check=Promise.withResolvers()
  const calls=[]
  const {dom,players,status,render}=view(t,async op=>{
    calls.push(op)
    if (op==='check_update') return check.promise
    if (op==='update_status') return {...next,stage:'downloading',percent:43}
    if (op==='install_update') return {...next,stage:'installing'}
    assert.fail(op)
  })
  render(initial)
  assert.ok(dom.autoUpdate.checked)
  const job=dom.checkUpdate.onclick()
  assert.ok(dom.checkUpdate.disabled)
  await status()
  assert.equal(dom.progress.value,43)
  assert.equal(dom.progress.hidden,false)
  assert.match(dom.updateBadge.textContent,/43%/)
  const ready={...next,stage:'ready'}
  players.busy=true
  check.resolve(ready)
  await job
  assert.ok(dom.progress.hidden)
  assert.ok(dom.installUpdate.disabled)
  dom.installUpdate.onclick()
  assert.deepEqual(calls,['check_update','update_status'])
  players.busy=false
  render(ready)
  assert.equal(dom.installUpdate.disabled,false)
  await dom.installUpdate.onclick()
  assert.equal(calls.at(-1),'install_update')
  assert.ok(dom.autoUpdate.disabled)
})

test('manual download has a separate install step and stale status cannot replace newer state',async t=>{
  const old=Promise.withResolvers()
  const {dom,status,render}=view(t,async(op,args)=>{
    if (op==='update_status') return old.promise
    if (op==='auto_update') {
      assert.deepEqual(args,{enabled:false})
      return {...initial,automatic:false}
    }
    if (op==='check_update') return {...next,automatic:false}
    if (op==='install_update') return {...next,automatic:false,stage:'ready'}
    assert.fail(op)
  })
  render(initial)
  const pending=status()
  dom.autoUpdate.checked=false
  await dom.autoUpdate.onchange()
  await dom.checkUpdate.onclick()
  old.resolve(initial)
  await pending
  assert.equal(dom.autoUpdate.checked,false)
  assert.equal(dom.installUpdate.hidden,false)
  assert.match(dom.installUpdate.textContent,/下载/)
  await dom.installUpdate.onclick()
  assert.match(dom.installUpdate.textContent,/重启/)
})

test('an update check failure is visible and retryable',async t=>{
  const {render,dom}=view(t,async()=>{throw Error('无法读取更新')})
  render(initial)
  await dom.checkUpdate.onclick()
  assert.equal(dom.updateMessage.textContent,'无法读取更新')
  assert.equal(dom.checkUpdate.disabled,false)
  assert.equal(dom.installUpdate.hidden,true)
})
