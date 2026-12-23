// Run before release and on all three build systems. The only game data
// entry point is a JSON catalogue. New file categories require review.
import { execFileSync } from 'node:child_process'
import { readFileSync, lstatSync } from 'node:fs'
import assert from 'node:assert/strict'
const text=file=>readFileSync(file,'utf8')
const pkg=JSON.parse(text('package.json'))
const catalog=JSON.parse(text('game/catalog.json'))
assert.match(pkg.version,/^\d+\.\d+\.\d+$/)
if (process.env.GITHUB_REF_TYPE==='tag') assert.equal(process.env.GITHUB_REF_NAME,'v'+pkg.version)
assert.deepEqual(Object.keys(catalog).sort(),['book','pieces','release','rules','signatures','stickers','tips','updates','variants'])
for (const key of ['book','rules','tips','pieces','updates']) assert(catalog[key].length>0,key)
assert.equal(catalog.signatures.length,catalog.pieces.length)
assert.equal(new Set(catalog.signatures).size,catalog.pieces.length)
assert(catalog.signatures.every(title=>typeof title==='string' && title.trim().length>0))
assert(text('docs/release.md').includes(catalog.release.edition))
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z']).toString().split('\0').filter(Boolean)
const roots=['README.md','LICENSE','NOTICE.md','package.json','package-lock.json','.github/workflows/release.yml',
  'electron-builder.yml','.gitignore','game/catalog.json','build/icon.png']
const allowed=/^(?:agent\/[a-z]+\.mjs|agent\/gui\/(?:index\.html|style\.css|icon\.png|[a-z]+\.js)|desktop\/(?:[a-z]+\.mjs|preload\.cjs)|docs\/[a-z-]+\.md|scripts\/[a-z-]+\.mjs|test\/[a-z-]+\.test\.mjs)$/
const art=new Set(catalog.pieces.flatMap((_,n)=>['piece','sticker','avatar','idle','gesture'].map(kind=>'agent/gui/art/'+kind+'-'+n+'.webp')))
const sensitive=/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|sk-(?:proj-|ant-)?[a-zA-Z0-9_-]{25,}|AIza[\w-]{32,}|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_\w{28,}|\/Users\/[^/]+\/|[a-z]+:\/\/[^\s/]+:[^\s/@]+@|\bMYSQL_DSN=)/
for (const file of roots) assert(files.includes(file),'Required file: '+file)
for (const file of files) {
  assert(roots.includes(file)||allowed.test(file)||art.has(file),'Review unexpected file: '+file)
  assert(lstatSync(file).isFile(),'Not a regular file: '+file)
  if (/\.(?:png|webp)$/.test(file)) continue
  const content=file.startsWith('test/') ? text(file).replace(/https:\/\/user:(?:pw@example\.com|password@demo\.invalid)/g,'fixture') : text(file)
  assert(!sensitive.test(content),'Review sensitive data in '+file)
  if (/^(agent|desktop)\//.test(file)) assert(!/from ['"][^'"]*(?:\/web\/|\.go['"])/.test(text(file)),file)
}
for (const file of art) assert(files.includes(file),'Missing game art: '+file)
console.log('Ready:',pkg.version,catalog.release.edition,files.length,'reviewed paths')
