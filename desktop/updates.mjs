import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'

const repo = 'czqclm/gaogao-friends'
const latest = 'https://api.github.com/repos/'+repo+'/releases/latest'
const stable = /^v(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/
export function assetName(os, arch) {
  if (os==='darwin' && ['arm64','x64'].includes(arch)) return 'Gaogao-Friends-macOS-'+arch+'.zip'
  if (os==='linux' && arch==='x64') return 'Gaogao-Friends-Linux-x64.AppImage'
  if (os==='win32' && arch==='x64') return 'Gaogao-Friends-Windows-x64.exe'
  throw Error('当前平台暂不支持自动更新')
}
export function release(data, current, name) {
  const {tag_name:tag, assets} = data
  if (data.draft || data.prerelease || !stable.test(tag) || !stable.test('v'+current)) throw Error('版本信息无效')
  const version = tag.slice(1)
  const delta = version.split('.').map((n,i)=>n-Number(current.split('.')[i])).find(n=>n!==0)
  if (!(delta>0)) return null
  const a = assets?.find(a=>a.name===name)
  const url = 'https://github.com/'+repo+'/releases/download/'+tag+'/'+name
  if (a?.browser_download_url!==url || !/^sha256:[a-f0-9]{64}$/.test(a.digest) ||
      !Number.isSafeInteger(a.size) || a.size<=0 || a.size>600*1024*1024) throw Error('安装包缺失或校验信息异常，请稍后重试')
  return {name,url,version,size:a.size,hash:a.digest.slice(7)}
}

// A shared public IP can exhaust the anonymous GitHub API quota. In that
// case the release itself has a second copy of the checksums and sizes.
export async function publishedRelease(request=fetch) {
  const opts={redirect:'manual',signal:AbortSignal.timeout(16000)}
  const res=await request(latest,{...opts,headers:{Accept:'application/vnd.github+json','Cache-Control':'no-cache'}})
  if (res.ok) return res.json()
  if (![403,429].includes(res.status)) throw Error('GitHub 暂不可用，请稍后重试')
  const root='https://github.com/'+repo+'/releases/'
  const pointer=await request(root+'latest/download/update.json',opts)
  const location=pointer.headers.get('location')
  const tag=location?.split('/').at(-2)
  if (!stable.test(tag) || location!==root+'download/'+tag+'/update.json') throw Error('更新清单来源异常')
  const body=await fetchAsset(location,request,opts)
  const chunks=[]
  let size=0
  for await (const chunk of body) {
    size+=chunk.length
    if (size>16384) throw Error('更新清单过大')
    chunks.push(chunk)
  }
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (data.tag_name!==tag) throw Error('更新清单版本不一致')
  return data
}
async function fetchAsset(url,request=fetch,opts) {
  const options = opts || {redirect:'manual',signal:AbortSignal.timeout(15*60*1000)}
  let res = await request(url,options)
  if ([301,302,303,307,308].includes(res.status)) {
    const dest = new URL(res.headers.get('location'))
    if (!['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(dest.origin) ||
        dest.username || dest.password) throw Error('下载来源校验失败')
    await res.body?.cancel()
    res = await request(dest,options)
  }
  if (res.status!==200) throw Error('GitHub 下载失败，请稍后重试')
  return res.body
}
export async function verify(file, info) {
  if ((await stat(file)).size!==info.size) throw Error('安装包长度异常')
  const hash=createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  if (hash.digest('hex')!==info.hash) throw Error('安装包 SHA-256 校验失败')
}
export async function download(dir,info,progress,request=fetchAsset) {
  const folder=join(dir,info.version)
  await mkdir(folder,{recursive:true,mode:0o700})
  const file=join(folder,info.name)
  try { await verify(file,info); return file } catch {}
  const tmp=file+'.'+randomUUID()+'.part'
  let bytes=0
  try {
    const stream=await request(info.url)
    const meter=new Transform({transform(data,_,done) {
      bytes+=data.length
      if (bytes>info.size) return done(Error('安装包长度超出预期'))
      progress(Math.floor(bytes*100/info.size))
      done(null,data)
    }})
    await pipeline(stream,meter,createWriteStream(tmp,{flags:'wx',mode:0o600}))
    await verify(tmp,info)
    await rename(tmp,file)
    return file
  } finally { await rm(tmp,{force:true}) }
}
export class Updater {
  constructor({version,automatic,dir,enabled,install,load=publishedRelease,get=download,notify}) {
    Object.assign(this,{dir,enabled,install,load,get,notify})
    this.state={version,automatic,stage:'idle',percent:0,message:''}
  }
  set(stage,message='') { Object.assign(this.state,{stage,message}); this.notify?.(); return this.state }
  async check() {
    const s=this.state
    if (!this.enabled) return this.set('idle','开发模式不安装更新')
    if (['checking','downloading','ready','installing'].includes(s.stage)) return s
    this.set('checking')
    try {
      this.info=release(await this.load(),s.version,assetName(process.platform,process.arch))
      s.latest=this.info?.version||s.version
      if (!this.info) return this.set('current')
      this.set('available')
      if (s.automatic) return await this.start()
    } catch (error) { this.set('error',error.message==='fetch failed'?'连接 GitHub 失败，请检查网络':error.message) }
    return s
  }
  async start() {
    const s=this.state
    if (s.stage==='available') {
      s.percent=0
      this.set('downloading')
      try {
        this.file=await this.get(this.dir,this.info,n=>{
          if (s.percent!==n) { s.percent=n; this.notify?.() }
        })
        return this.set('ready',s.automatic?'下次空闲退出时自动安装，也可以现在重启。':'校验完成，可安装并重启。')
      } catch { return this.set('error','下载或 SHA-256 校验失败，未安装更新') }
    }
    if (s.stage!=='ready') return s
    this.set('installing')
    try {
      await verify(this.file,this.info)
      await this.install(this.file,this.info)
    } catch { return this.set('error','无法安装，请检查安装目录写权限，或从 GitHub Releases 手动更新') }
    return s
  }
}
