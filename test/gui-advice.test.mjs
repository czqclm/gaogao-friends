import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Settings} from '../agent/settings.mjs'
import {Fleet} from '../agent/fleet.mjs'

const html=readFileSync(new URL('../agent/gui/index.html',import.meta.url),'utf8')

test('all three live frequency controls are visible outside the locked model form',()=>{
  const section=html.match(/<section class="tuning">([\s\S]+?)<\/section>/)[1]
  const controls=[...section.matchAll(/<input type="range"[^>]+>/g)].map(m=>m[0])
  assert.equal(controls.length,3)
  for (const id of ['chatRate','stickerRate','adviceRate']) {
    const field=controls.find(s=>s.includes('id="'+id+'"'))
    assert.match(field,/min="0"/)
    assert.match(field,/max="100"/)
    assert.doesNotMatch(field,/disabled|hidden/)
    assert.match(section,new RegExp('<label for="'+id+'"'))
  }
  assert.match(section,/主动给玩家操作建议/)
})

test('the renderer restores and live-tunes advice independently of chat and other tabs',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'friends-advice-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const initial=new Settings(dir)
  const other=initial.addTab()
  initial.tune({adviceRate:33,chatRate:0,stickerRate:17,idleSeconds:4})
  other.tune({adviceRate:82})
  const fleet=new Fleet(new Settings(dir))
  const main=fleet.slots.get('main')
  main.pilot={active:true,records:[],config:main.settings.config,resetIdle(){}}

  // Use the shipped renderer and the real controller without network or OS accounts.
  const fields={},events={}
  for (const [,id] of html.matchAll(/ id="([^"]+)"/g)) fields[id]={
    dataset:{},style:{setProperty(){}},classList:{toggle(){}},addEventListener(){},
    setAttribute(){},checkValidity:()=>true,querySelectorAll:()=>[]
  }
  globalThis.document={images:[],getElementById:id=>fields[id],querySelector:()=>({}),
    addEventListener:(event,handler)=>{events[event]=handler}}
  globalThis.window={friends:{invoke:async(op,args)=>{
    const value=await fleet.invoke(op,args)
    return structuredClone(op==='view'?{...value,update:{stage:'idle'}}:value)
  }}}
  t.after(()=>{delete globalThis.document;delete globalThis.window})
  t.mock.timers.enable({apis:['setTimeout']})
  await import('../agent/gui/app.js')
  const switchTo=tab=>events.click({target:{closest:()=>({dataset:{tab}})}})
  const change=async (id,value)=>{
    fields[id].value=String(value)
    fields[id].oninput?.()
    fields[id].onchange()
    await new Promise(resolve=>setImmediate(resolve))
  }

  assert.equal(fields.fatal.textContent,undefined)
  assert.equal(fields.fields.disabled,true)
  assert.equal(fields.adviceValue.textContent,'33%')
  await change('adviceRate',100)
  assert.equal(main.pilot.config.adviceRate,100)
  assert.equal(main.pilot.config.chatRate,0)
  assert.equal(main.pilot.config.stickerRate,17)
  await change('idleSeconds',0)
  assert.equal(fields.advicePaused.hidden,false)
  assert.equal(main.pilot.config.adviceRate,100)
  await change('idleSeconds',4)
  assert.equal(fields.advicePaused.hidden,true)
  await switchTo(other.id)
  assert.equal(fields.adviceValue.textContent,'82%')
  // Switching tabs mid-drag flushes the old tab's edit before changing player.
  fields.adviceRate.value='0'
  fields.adviceRate.oninput()
  await switchTo('main')
  assert.equal(fields.adviceValue.textContent,'100%')
  const saved=new Settings(dir)
  assert.equal(saved.config.adviceRate,100)
  assert.equal(saved.tabs.get(other.id).config.adviceRate,0)
})
