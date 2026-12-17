import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { Updater, publishedRelease, release, download, assetName } from '../desktop/updates.mjs'
import { replaceFile } from '../desktop/install.mjs'

const name=assetName(process.platform,process.arch)
const bytes=Buffer.from('verified asset')
const digest='sha256:'+createHash('sha256').update(bytes).digest('hex')
const url='https://github.com/czqclm/gaogao-friends/releases/download/v2.10.1/'+name
const asset={name,browser_download_url:url,size:bytes.length,digest}
const data={tag_name:'v2.10.1',assets:[asset]}
async function temp(t) {
  const dir=await mkdtemp(join(tmpdir(),'updater-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
test('production repository, platform and strict upgrade direction',()=>{
  for (const current of ['2.10.1','2.10.2','3.0.0']) assert.equal(release(data,current,name),null)
  assert.equal(release(data,'2.9.1',name).version,'2.10.1')
  for (const override of [{tag_name:'v2.11.0-rc'},{draft:true},{prerelease:true},{assets:[]}]) {
    assert.throws(()=>release({...data,...override},'2.0.0',name))
  }
  for (const override of [{digest:null},{browser_download_url:'https://example.org/update'},{size:1e10}]) {
    assert.throws(()=>release({...data,assets:[{...asset,...override}]},'2.0.0',name))
  }
  assert.throws(()=>assetName('sunos','x64'))
})
test('automatic download, checksum mismatch, manual install, and recheck before install',async t=>{
  const dir=await temp(t)
  let installed=0
  const run=automatic=>new Updater({dir,version:'2.0.0',enabled:true,automatic,
    load:async()=>data,install:()=>{installed++},
    get:(...args)=>download(...args,async()=>Readable.from([bytes]))})
  const info=release(data,'2.0.0',name)
  for (const bytes of [Buffer.from('tiny'),Buffer.alloc(info.size),Buffer.alloc(info.size+10)]) {
    await assert.rejects(download(dir,info,()=>{},async()=>Readable.from([bytes])))
  }
  const a=run(true)
  assert.equal((await a.check()).stage,'ready')
  assert.equal(a.state.percent,100)
  await writeFile(a.file,Buffer.alloc(info.size))
  assert.equal((await a.start()).stage,'error')
  assert.equal(installed,0)
  const b=run(false)
  assert.equal((await b.check()).stage,'available')
  assert.equal((await b.start()).stage,'ready')
  assert.equal((await b.start()).stage,'installing')
  assert.equal(installed,1)
})
test('replacement rollback preserves an executable if incoming file disappears', async t=>{
  const dir=await temp(t)
  const [next,target,backup]=['new','app','previous'].map(x=>join(dir,x))
  await writeFile(target,'old')
  await assert.rejects(replaceFile(next,target,backup))
  assert.equal(await readFile(target,'utf8'),'old')
  await writeFile(next,'upgrade')
  await replaceFile(next,target,backup)
  assert.equal(await readFile(target,'utf8'),'upgrade')
  assert.equal(await readFile(backup,'utf8'),'old')
})
test('GitHub rate limits use the same repository release with bounded, verified redirects',async()=>{
  const requests=[]
  const manifest=url.slice(0,url.lastIndexOf('/')+1)+'update.json'
  const serve=async(input,opts)=>{
    assert.equal(opts.redirect,'manual')
    requests.push(String(input))
    if (requests.length===1) return new Response(null,{status:403})
    if (requests.length===2) return Response.redirect(manifest)
    if (requests.length===3) return Response.redirect('https://release-assets.githubusercontent.com/test')
    return Response.json(data)
  }
  assert.deepEqual(await publishedRelease(serve),data)
  assert.equal(requests[2],manifest)
  const blocked=async url=>url.includes('api.github.com')?new Response(null,{status:429}):Response.redirect('https://example.org/update.json')
  await assert.rejects(publishedRelease(blocked),/来源/)
})
