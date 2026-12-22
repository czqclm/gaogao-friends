import test from 'node:test'
import assert from 'node:assert/strict'
import {choices} from '../agent/menu.mjs'
import catalog from '../game/catalog.json' with {type:'json'}

// Simulated public snapshots. Changing the menu never consumes a card locally.
function table(size=56) {
  const cards=['reverse','double','remote','boots','turtle','reroll']
  const items=catalog.book.filter(e=>e.kind==='item' && cards.includes(e.id))
    .map(({id,title,summary,target})=>({id,name:title,desc:summary,target}))
  const tiles=Array.from({length:size},(_,id)=>({id,name:'格'+id,city:Math.floor(id/10),
    kind:id<40 && id%10===3 ? 'fork' : 'land'}))
  for (let city=0;city<4;city++) {
    for (const [i,kind] of ['challenge','chance','bonus'].entries()) {
      Object.assign(tiles[40+city*3+i],{city,kind})
    }
    if (size===56) Object.assign(tiles[52+city],{city,kind:'item'})
  }
  const p={id:'me',online:true,pos:4,items:cards}
  const g={phase:'roll',turn:0,round:3,deadline:1000}
  const c={status:'online',me:p,release:catalog.release,now:()=>100,board:{tiles,items},
    room:{game:g,players:[p,{id:'other'}],config:{mode:'rounds',rounds:30}}}
  const actions=action=>choices(c,{trades:false}).filter(a=>a.cmd.action===action)
  const uses=()=>[...new Set(actions('use').map(a=>a.cmd.item))].sort()
  const use=(item,value)=>actions('use').find(a=>a.cmd.item===item && a.cmd.value===value)
  return {c,p,g,actions,uses,use}
}

test('either order pairs reverse with one modifier and keeps the wire commands unchanged',()=>{
  for (const modifier of ['double','remote']) {
    const {p,g,actions,uses,use}=table()
    const card={action:'use',item:'reverse'}
    assert.deepEqual(use('reverse').cmd,card)
    assert.doesNotMatch(actions('roll')[0].label,/反向/)
    g.itemsUsed=1
    p.reverseArmed=true
    assert.deepEqual(uses(),['double','remote'])
    assert.match(use('double').label,/反向/)
    assert.equal(actions('use').filter(a=>a.cmd.item==='remote').length,6)
    assert.deepEqual(use('remote',4).cmd,{action:'use',item:'remote',value:4})
    delete p.reverseArmed
    if (modifier==='double') g.double=true
    else p.remoteDice=2
    assert.deepEqual(uses(),['reverse'])
    assert.deepEqual(use('reverse').cmd,card)
    assert.match(use('reverse').label,modifier==='double' ? /反向.*翻倍/ : /遥控.*反向.*#41.*#40/)
    p.reverseArmed=true
    g.itemsUsed=2
    assert.deepEqual(uses(),[])
    const [roll]=actions('roll')
    assert.deepEqual(roll.cmd,{action:'roll'})
    assert.match(roll.label,modifier==='double' ? /反向.*翻倍骰 ×2/ : /反向.*遥控 2 点.*#41.*#40/)
    delete p.reverseArmed
    delete g.double
    delete p.remoteDice
    assert.equal(actions('roll')[0].label,'掷骰')
  }
})

test('movement conflicts, card limits, older hosts and inactive seats do not offer illegal commands',()=>{
  for (const [game,player] of [[{boost:3},{}],[{},{slowMoves:1}],[{},{rerollArmed:true}],
    [{itemsUsed:3},{}],[{turn:1},{}],[{rollOffer:5},{}],[{},{hospital:true}],[{},{jailed:true}]]) {
    const {p,g,uses}=table()
    Object.assign(p,player)
    Object.assign(g,game)
    assert.deepEqual(uses(),[])
  }
  const {c,p,uses}=table()
  p.halve=true
  assert(uses().includes('reverse'))
  p.reverseArmed=true
  assert.deepEqual(uses(),['double'])
  delete p.reverseArmed
  p.items=[]
  assert.deepEqual(uses(),[])
  p.items=['reverse']
  c.release={iteration:79}
  c.board.items=c.board.items.filter(it=>it.id!=='reverse')
  assert.deepEqual(uses(),[])
})

test('remote previews follow the pending direction, including forks, blockers, and rebound',()=>{
  const {p,g,actions,use}=table()
  p.pos=5
  assert.match(use('remote',3).label,/#8 /)
  Object.assign(p,{reverseArmed:true,spirit:'snail'})
  g.news='rain'
  assert.match(use('remote',2).label,/反向.*#52 .*#42 /)
  assert.match(use('remote',3).label,/#41 .*#40 /)
  assert.match(use('remote',6).label,/#1 /)
  g.blocks={52:{owner:'other'},42:{owner:p.id}}
  assert.match(use('remote',4).label,/#52 .*路障.*#3 /)
  p.blockReturn=true
  assert.match(use('remote',6).label,/限走 1 格.*#4 /)
  p.remoteDice=6
  assert.match(actions('roll')[0].label,/限走 1 格.*#4 /)
  delete p.remoteDice
  delete p.blockReturn
  p.pos=0
  assert.match(use('remote',1).label,/#39 /)
  p.pos=40
  assert.match(use('remote',1).label,/#3 /)
  delete p.reverseArmed
  assert.match(use('remote',1).label,/#42 /)
})

test('path labels use the active movement direction and stop at a second decision or a roadblock',()=>{
  for (const size of [52,56]) {
    const {p,g,actions}=table(size)
    const paths=()=>actions('path')
    Object.assign(g,{phase:'path',steps:1,reverse:true})
    assert.deepEqual(paths().map(a=>a.cmd),[{action:'path',value:0},{action:'path',value:1}])
    assert.match(paths()[0].label,size===52 ? /反向.*机遇.*#42 / : /反向.*机遇.*#52 /)
    assert.match(paths()[1].label,/反向.*挑战.*#42 /)
    g.steps=2
    assert.match(paths()[0].label,/#41 /)
    assert.match(paths()[1].label,/#40 /)
    g.steps=3
    assert(paths().every(a=>a.label.includes('#3 ')))
    g.steps=14
    assert(paths().every(a=>/#34 .*剩 2 步，再选路/.test(a.label)))
    g.blocks={40:{owner:'other'}}
    assert.match(paths()[1].label,/#40 .*路障/)
    assert.match(paths()[0].label,/#34 .*再选路/)
    delete g.blocks
    delete g.reverse
    p.pos=33
    assert(paths().every(a=>/#3 .*剩 2 步，再选路/.test(a.label) && !a.label.includes('反向')))
  }
})
