import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { join, dirname, resolve } from 'node:path'
import { mkdtemp, lstat, chmod, copyFile, rename, rm, realpath } from 'node:fs/promises'
import { verify } from './updates.mjs'

const exec = promisify(execFile)
export async function replaceFile(next, target, backup) {
  if ((await lstat(target)).isSymbolicLink()) throw Error('不替换符号链接')
  await rename(target,backup)
  try { await rename(next,target) }
  catch (error) {
    await rename(backup,target)
    throw error
  }
}
export async function install(file,info,restart) {
  if (process.platform==='win32') {
    const child=spawn(file,['/S','--updated',...(restart?['--force-run']:[])],{detached:true,stdio:'ignore'})
    await once(child,'spawn')
    child.unref()
    return
  }
  const mac=process.platform==='darwin'
  const target=mac?resolve(process.execPath,'../../..'):process.env.APPIMAGE
  if (!target || (mac && (!target.endsWith('.app') || /\/AppTranslocation\/|^\/Volumes\//.test(target)))) throw Error('请先安装客户端')
  const tmp = await mkdtemp(join(dirname(target),'.gaogao-install-'))
  const backup = join(tmp,'previous')
  let swapped=false
  try {
    let next
    if (mac) {
      const stage=join(tmp,'new')
      await exec('/usr/bin/ditto',['-x','-k',file,stage])
      next=join(stage,'糕糕的AI朋友们.app')
      if (await realpath(next)!==join(await realpath(stage),'糕糕的AI朋友们.app')) throw Error('安装路径异常')
      await exec('/usr/bin/codesign',['--verify','--deep','--strict',next])
      for (const [key,value] of [['CFBundleIdentifier','io.github.czqclm.gaogao.friends'],['CFBundleShortVersionString',info.version]]) {
        const result=await exec('/usr/bin/plutil',['-extract',key,'raw',join(next,'Contents','Info.plist')])
        if (result.stdout.trim()!==value) throw Error('应用标识或版本不匹配')
      }
    } else {
      next=join(tmp,'new.AppImage')
      await copyFile(file,next)
      await verify(next,info)
      await chmod(next,0o755)
    }
    await replaceFile(next,target,backup)
    swapped=true
  } finally {
    // Preserve the backup if a rollback failed.
    if (swapped || !(await lstat(backup).catch(()=>null))) await rm(tmp,{recursive:true,force:true}).catch(()=>{})
  }
  return target
}
