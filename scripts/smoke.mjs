import { statSync } from 'node:fs'
import { assetName } from '../desktop/updates.mjs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
const name='糕糕的AI朋友们'
const target={
  darwin:['mac'+(process.arch==='arm64'?'-arm64':''),name+'.app','Contents','MacOS',name],
  win32:['win-unpacked',name+'.exe'],
  linux:['linux-unpacked','gaogao-friends']
}[process.platform]
const args=['--smoke-test']
if (process.platform==='linux' && process.env.GITHUB_ACTIONS==='true') args.push('--no-sandbox')
const result=spawnSync(join('dist',...target),args,{stdio:'inherit',timeout:60000})
if (result.error) throw result.error
if (result.status!==0) process.exit(1)

if (process.env.GITHUB_ACTIONS==='true') {
  const filename=assetName(process.platform,process.arch)
  if (statSync(join('dist',filename)).size<1024*1024) throw Error('Invalid package '+filename)
}
