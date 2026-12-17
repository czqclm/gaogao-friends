import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,rmSync,readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Settings } from '../agent/settings.mjs'
import { Fleet } from '../agent/fleet.mjs'
import { ONLINE,gameURL,parseRoom,login } from '../agent/game.mjs'

const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
const config={provider:'custom',protocol:'chat',model:'tiny',endpoint:'http://127.0.0.1:1234/v1',key:'only-in-secret-store',prompt:'开心玩'}
function profile(t,store=storage) {
  const dir=mkdtempSync(join(tmpdir(),'friends-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return new Settings(dir,store)
}
test('three saved accounts, re-login, server scope and deletion',t=>{
  const s=profile(t)
  const a=s.remember('online',{uid:1},'cookie-one')
  const b=s.remember('https://elsewhere.example/base',{uid:1},'cookie-two')
  s.remember('online',{uid:2},'cookie-three')
  assert.throws(()=>s.remember('online',{uid:3},'fourth'),/最多/)
  assert.equal(s.remember(ONLINE,{uid:1},'refreshed').id,a.id)
  const copy=new Settings(s.dir,storage)
  assert.equal(copy.accounts.length,3)
  assert.equal(copy.cookie(b.id),'cookie-two')
  assert.equal(copy.cookie(a.id),'refreshed')
  copy.forget(a.id)
  assert.throws(()=>copy.cookie(a.id))
  copy.remember('online',{uid:3},'fourth')
  assert.equal(copy.accounts.length,3)
})
test('three tabs, independent models and live sliders',async t=>{
  const s=profile(t),f=new Fleet(s)
  const {id}=await f.invoke('new_tab')
  await f.invoke('new_tab')
  await assert.rejects(f.invoke('new_tab'),/最多/)
  await f.invoke('configure',config)
  await f.invoke('tune',{tab:id,chatRate:0,stickerRate:100})
  await assert.rejects(f.invoke('tune',{chatRate:101}))
  const copy=new Settings(s.dir,storage)
  assert.equal(copy.config.chatRate,65)
  assert.equal(copy.modelKey('custom'),config.key)
  assert.equal(copy.tabs.get(id).config.chat,false)
  assert.equal(copy.tabs.get(id).config.stickerRate,100)
  assert.equal(copy.tabs.get(id).modelKey('custom'),'')
  assert(!JSON.stringify(await f.invoke('view')).includes(config.key))
  await f.invoke('close_tab',{tab:id})
  assert.equal(f.tabs().length,2)
})
test('endpoint and wire protocol changes cannot silently reuse a key',async t=>{
  const s=profile(t),f=new Fleet(s)
  s.configure(config)
  for (const change of [{protocol:'claude'},{endpoint:'https://elsewhere.example/v1'}]) {
    assert.throws(()=>s.configure({...config,key:'',...change}),/接口地址/)
    await assert.rejects(f.invoke('models',{provider:'custom',...change}),/接口地址/)
  }
  for (const change of [{prompt:config.key},{model:config.key},{endpoint:config.endpoint+'/'+config.key}]) {
    assert.throws(()=>s.configure({...config,key:'',...change}),/密钥/)
  }
  assert(!readFileSync(s.file,'utf8').includes(config.key))
  s.configure({...config,key:'',clear:true})
  assert.equal(s.modelKey('custom'),'')
})
test('no plaintext keys or game sessions when a keyring is unavailable',t=>{
  const s=profile(t,{...storage,getSelectedStorageBackend:()=>'basic_text'})
  s.configure(config)
  s.remember('online',{uid:1},'private-cookie')
  assert.equal(s.modelKey('custom'),config.key)
  assert.deepEqual(readdirSync(s.dir),['session-preferences.json'])
  assert(!/private-cookie|only-in-secret-store/.test(readFileSync(s.file,'utf8')))
  assert.equal(new Settings(s.dir,null).modelKey('custom'),'')
})
test('game server URLs, invite boundaries and login error handling',async t=>{
  assert.equal(gameURL(),ONLINE)
  assert.equal(gameURL('https://example.org/test'),'https://example.org/test/')
  assert.equal(gameURL('http://localhost:8080'),'http://localhost:8080/')
  for (const url of ['file:///foo','http://remote.test','https://user:pw@example.com','https://example.org/?secret=1']) assert.throws(()=>gameURL(url))
  assert.throws(()=>parseRoom('https://example.org/?room=ABC123',ONLINE))
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.redirect,'error')
    return Response.json({error:'secret-input'},{status:401})
  })
  await assert.rejects(login('online','client','secret-input'),e=>!e.message.includes('secret-input')&&e.status===401)
})
