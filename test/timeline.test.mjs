import test from 'node:test'
import assert from 'node:assert/strict'
import {appendFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {ReviewTimeline,lastSnapshot} from '../agent/timeline.mjs'

function scratch(t) {
  const dir=mkdtempSync(join(tmpdir(),'friends-timeline-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return join(dir,'ABC123.jsonl')
}
function snapshot(round,worth=3000) {
  return {round,me:1,rev:round+10,cursor:round+4,metrics:{income:100},
    players:[[0,1,1000,worth],[1,2,2000,2500]],logs:['第1席 买地 '+round]}
}
test('resume finds a checkpoint across large UTF-8 lines, trailing decisions and interrupted writes',t=>{
  const file=scratch(t)
  const last={...snapshot(2),logs:['房间记录'.repeat(7500)]}
  writeFileSync(file,[snapshot(1),last,{interaction:'文字'.repeat(6000)}].map(x=>JSON.stringify(x)).join('\n')+'\n{"rev":')
  assert.deepEqual(lastSnapshot(file),last)
  writeFileSync(file,'')
  assert.equal(lastSnapshot(file),undefined)
  writeFileSync(file,JSON.stringify(snapshot(5)))
  assert.deepEqual(lastSnapshot(file),snapshot(5))
})
test('long games use the same bounded summaries whether replayed from disk or updated live',async t=>{
  const file=scratch(t), timeline=new ReviewTimeline()
  const rows=[]
  for (let round=1;round<=200;round++) {
    rows.push(snapshot(round,round===72?9000:3000))
    if (round===72) rows.push({action:{action:'trade',item:'accept'},status:'已执行',pricing:{实际补差:120,建议补差:100}})
  }
  for(const row of rows)timeline.add(row)
  writeFileSync(file,rows.map(x=>JSON.stringify(x)).join('\n')+'\n')
  appendFileSync(file,'not-a-complete-record')
  const recovered=await ReviewTimeline.fromFile(file)
  const summary=timeline.selected()
  assert.equal(summary.length,6)
  assert.equal(summary[0].轮,1)
  assert.equal(summary.at(-1).轮,200)
  assert(summary.some(r=>r.轮===72 && r.主要事件.includes('接受报价')))
  assert.deepEqual(recovered.selected(),summary)
  assert.equal(timeline.best.length,4)
})
test('only the current seat and at most 12 final events are kept per round',()=>{
  const timeline=new ReviewTimeline()
  for(let i=0;i<30;i++) timeline.add({...snapshot(1),logs:['第1席 事件-'+i,'第2席 其他人','第1席 https://demo.invalid/']})
  const [{主要事件}]=timeline.selected()
  assert.match(主要事件,/事件-29/)
  assert.doesNotMatch(主要事件,/https|其他人|事件-17/)
  assert.equal(主要事件.split('；').length,12)
})
test('aborted replay loading immediately stops before generating a model request',async t=>{
  const file=scratch(t)
  writeFileSync(file,JSON.stringify(snapshot(1)))
  await assert.rejects(ReviewTimeline.fromFile(file,AbortSignal.abort()),{name:'AbortError'})
})
