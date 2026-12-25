// Pricing, route previews and inventory decisions adapted from the independent
// gaogao-cli player. The client keeps the final legal commands in memory.
// The rule catalogue contains public data only and is never evaluated.
/*
MIT License

Copyright (c) 2026 gaogao-cli contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import catalog from '../game/catalog.json' with {type:'json'}
import { iteration } from './roster.mjs'

const byKind = kind => Object.fromEntries(catalog.book.filter(e => e.kind === kind)
  .map(e => [e.id, [e.title, e.faces ? e.faces.join('') : e.summary]]))
export const talents = byKind('talent')
export const diceTypes = byKind('die')
export const spirits = byKind('spirit')
const partners = new Map(catalog.book.filter(e => e.kind === 'land').map(e => [e.id,e.partner]))
const regular = new Set(catalog.book.filter(e => e.ordinary).map(e => e.id))
export const ordinary = id => regular.has(id)
export const partner = tile => partners.get(tile.id)

// Only the initiator spends a trade. Buyout charges stop accruing at round 40.
const bonus = g => Math.max(0, Math.floor(g.round / 10) - 1)
export const tradesLeft = (g,p) => Math.max(0, 2 + bonus(g) - (p.tradesUsed || 0))
export const buyoutsLeft = (g,p) => Math.max(0, 2 + Math.min(3,bonus(g)) - (p.buyoutsUsed || 0))
export const bailPrice = g => Math.min(500, 50 + Math.max(0,g.round - 1) * 20)

const rules = Object.freeze({
  ...catalog, buyoutsLeft, tradesLeft, editions:[catalog.release],
  bookEntries:() => catalog.book
})
export const rulesFor = () => rules

export const lap = p => Math.floor((p.walked || 0) / 48)
export const talentReady = (p, id) => p?.talent === id && lap(p) >= (p.talentLap || 0)
export const active = (p, until) => until > (p.turns || 0)
export const frozen = p => active(p, p.frozenUntil)
export const canPlayCard = ({g, p, turn}) => turn && g.phase === 'roll' && !p.pick &&
  !g.rollOffer && !p.jailed && !p.hospital && (g.itemsUsed || 0) < 3
export const itemName = (board, id) => board.items?.find(x => x.id === id)?.name || id
export const tileName = (board, n) => '#' + n + ' ' + (board.tiles[n]?.name || '')
export const bond = (p, city) => Array.isArray(p.bonds) ? p.bonds.includes(city) : p.bond === city

// A failed version probe must not apply the bundled rules to an older host.
export function globalShenzhen({release, board}) {
  const version = iteration(release)
  return version == null ? /全图.*六折.*全图.*八折/.test(board?.cities?.[0]?.perk || '') : version >= 91
}
const shenzhenDiscount = (s, tile) => !s.p.out && bond(s.p, 0) && (tile.city === 0 || globalShenzhen(s))

export function tax(g, p, n, price) {
  const holdings = Object.values(g.plots || {}).filter(x => x.owner === p.id).length
  const rate = Math.min(70, 20 + 5 * holdings) - (bond(p, 1) ? 5 : 0)
  const summit = g.news === 'summit' && Math.floor(n / 10) === 1
  return Math.ceil(price * rate / (summit ? 200 : 100))
}

export function bankPrice(s, tile) {
  const {g} = s
  let price = g.quotes?.[tile.id]?.price ?? tile.price
  if (g.news === 'boom') price = Math.floor(price * 12 / 10)
  return shenzhenDiscount(s, tile) ? Math.floor(price * 8 / 10) : price
}

export function shopPrice({room, g, p}, item) {
  const gap = Math.max(0, ...room.players.filter(o => !o.out).map(o =>
    (g.worth?.[o.id] || 0) - (g.worth?.[p.id] || 0)))
  const discount = Math.max(g.news === 'sale' ? 50 : 0, bond(p, 2) ? 30 : 0,
    p.talent === 'haggle' ? 20 : 0, gap >= 3000 ? 20 : gap >= 2000 ? 15 : gap >= 1000 ? 10 : 0)
  let price = Math.floor(item.price * (100 - discount) / 100)
  if (p.spirit === 'tanuki') price = Math.floor(price * 13 / 10)
  return Math.max(0, price - (p.shopCredit || 0) - (p.mallCredit || 0))
}

export function buildPrice(s, tile) {
  const {g, p} = s
  const paired = partner(tile)
  const rate = Math.min(shenzhenDiscount(s, tile) ? 60 : 100,
    g.plots[paired]?.owner === p.id ? 85 : 100, g.news === 'boom' ? 70 : 100,
    g.news === 'develop' || (g.news === 'summit' && tile.city === 1) ? 50 : 100)
  const rebate = (talentReady(p, 'architect') ? 120 : 0) + (p.spirit === 'sakura' ? 150 : 0)
  return Math.max(0, Math.floor(tile.upgrade * rate / 100) - rebate - (p.buildCredit || 0))
}

const businesses = {
  villa: ['豪华别墅', 100, '全额租金'],
  hotel: ['星级酒店', 75, '每轮首次收租赠普通道具'],
  bank: ['商业银行', 60, '每轮分红 60'],
  mall: ['百货商场', 70, '每三回合领购物券 120'],
  park: ['游乐园', 65, '邀请访客参加小游戏']
}

// Landing on a property and using a permit share the same choices and fees.
export function upgrades(s, n) {
  const tile = s.board.tiles[n], plot = s.g.plots?.[n]
  if (plot?.owner !== s.p.id || plot.level >= 2 || !tile) return []
  const price = buildPrice(s, tile)
  if (price > s.p.cash) return []
  const fee = '花费 ' + price + (talentReady(s.p, 'architect') ? '，升级后奖励 60' : '')
  if (!plot.level) return [{text: '', label: '小楼 · ' + fee}]
  return Object.entries(businesses).map(([text, [name, rate, note]]) =>
    ({text, label: name + ' · ' + fee + ' · 租金 ' + rate + '% · ' + note}))
}

export function canRaiseRent({g, p, board}, city) {
  if (active(p, p.streetUntil?.[city])) return false
  return Object.entries(g.plots || {}).some(([n, plot]) => {
    const t = board.tiles[n]
    if (plot.owner !== p.id || t?.city !== city) return false
    return rentInfo(t,plot,p,g,true).rent > rentInfo(t,plot,p,g).rent
  })
}

// Lay out one 48-space circuit, keeping the current lane if already inside
// it. The old board has a shared bonus square instead of four supply squares.
function circuit(board, start, branch) {
  const track = []
  for (const [n,tile] of board.tiles.slice(0,40).entries()) {
    track.push(n)
    if (tile?.kind !== 'fork') continue
    const card = 40 + tile.city * 3
    const supply = board.tiles.length === 52 ? card + 2 : 52 + tile.city
    const lanes = [[card + 1, supply], [card, card + 2]]
    const lane = lanes[branch]
    track.push(...(lane.includes(start) ? lane : lanes.find(row => row.includes(start)) || lane))
  }
  return track
}

export function preview({board, p, g}, steps, branch, reverse = g.phase === 'roll' ? p.reverseArmed : g.reverse) {
  const track = circuit(board, p.pos, branch)
  let i = track.indexOf(p.pos), pos = p.pos, decisions = 0
  if (i < 0) return ''
  for (let remaining = steps; remaining > 0; remaining--) {
    if (pos < 40 && pos % 10 === (reverse ? 4 : 3) && ++decisions > 1) {
      return tileName(board, pos) + '（剩 ' + remaining + ' 步，再选路）'
    }
    i = (i + (reverse ? -1 : 1) + track.length) % track.length
    pos = track[i]
    if (g.blocks?.[pos] && g.blocks[pos].owner !== p.id) return tileName(board, pos) + '（路障）'
  }
  return tileName(board, pos)
}

function remotePreview(s, value, reverse) {
  const steps = s.p.blockReturn ? 1 : value
  const stops = new Set([0,1].map(branch => preview(s, steps, branch, reverse)))
  const limit = s.p.blockReturn ? ' · 路障反弹限走 1 格' : ''
  return value + ' 点' + limit + ' · ' + (reverse ? '反向' : '') + '预计 ' + [...stops].join(' / ')
}

export function rollLabel(s) {
  const {g,p} = s
  const roll = p.reverseArmed ? '反向掷骰' : '掷骰'
  if (p.remoteDice) return roll + ' · 遥控 ' + remotePreview(s,p.remoteDice,p.reverseArmed)
  return [roll, g.double && '翻倍骰 ×2', p.halve && '步数减半', p.blockReturn && '路障反弹限走 1 格']
    .filter(Boolean).join(' · ')
}

export const lawyerReady = p => talentReady(p,'lawyer')
export function cost(g,p,price,tile) {
  const fee = tax(g,p,tile.id,price)
  return {tax:fee, total:price+fee}
}

export function rentInfo(tile,lot,p,g,streetActive=active(p,p.streetUntil?.[tile.city])) {
  const protectedLot = active(p,lot.protectedUntil)
  if (active(p,lot.sealedUntil)) return {rent:0, protected:protectedLot}
  const payout = lot.level === 2 ? businesses[lot.business]?.[1] ?? 100 : 100
  const base = Math.floor(tile.rents[lot.level || 0] * payout / 100)
  // Use only the bonus advertised by the connected server. Older rooms
  // can reach the same rounds without ever raising rents.
  const boosts = (g.rentBoostPct || 0) + (active(p,lot.doubleRentUntil) ? 100 : 0) + (tile.city === 1 && bond(p,1) ? 40 : 0)
  const street = streetActive ? Math.max(100,Math.floor(base * 0.3)) : 0
  const gross = Math.min(base * 2,1400,Math.floor(base * (100 + boosts) / 100) + street)
  return {rent:g.news === 'crisis' ? Math.floor(gross * 0.6) : gross, protected:protectedLot}
}

const movement = new Set(['boots', 'double', 'remote', 'reroll', 'turtle', 'reverse'])
const negative = new Set(['poor', 'snail', 'tanuki', 'shark'])
const ownProperty = new Set(['permit', 'doubleRent', 'protect'])
const rivalProperty = new Set(['downgrade', 'forceAuction', 'seal'])
const fixed = p => p.remoteDice || p.slowMoves

function canRally({g, room, p}) {
  if (frozen(p) || g.news === 'crackdown') return false
  return Object.entries(g.plots || {}).some(([n, lot]) => {
    const owner = room.players.find(o => o.id === lot.owner)
    const price = Math.ceil(g.quotes?.[n]?.proceeds / 2)
    return owner && !owner.out && g.worth?.[owner.id] > g.worth?.[p.id] &&
      !active(owner, lot.protectedUntil) && price > 0 && price + tax(g, p, n, price) <= p.cash
  })
}

function available(s, item) {
  const {room, g, p} = s
  if (movement.has(item)) {
    if (g.boost || p.slowMoves || p.rerollArmed) return false
    if (p.reverseArmed && item !== 'double' && item !== 'remote') return false
    if ((g.double || p.remoteDice) && item !== 'reverse') return false
  }
  switch (item) {
    // The trade command handles deed offers. The other four are passive.
    case 'deed': case 'counter': case 'reflect': case 'bail': case 'insurance': return false
    case 'remote': case 'turtle': return !p.halve
    case 'reroll': return !p.blockReturn
    case 'permit': return !p.permitUsed
    case 'guard': return !g.guards?.[p.id]
    case 'summon': return !p.spirit || negative.has(p.spirit)
    case 'cleanse': return negative.has(p.spirit)
    case 'block': return !Object.values(g.blocks || {}).some(b => b.owner === p.id)
    case 'forceAuction': return g.news !== 'crackdown'
    case 'rally': return canRally(s)
    case 'parcel': case 'parcelPlus':
      return room.config?.mode !== 'rounds' || g.round + (item === 'parcel' ? 3 : 5) <= room.config.rounds
    default: return true
  }
}

function eligible({g, p}, item, o, index) {
  if (o.id === p.id || o.out) return false
  const move = item === 'swap' || item === 'magnet'
  const detain = item === 'sendJail' || item === 'sendHospital'
  if (move || detain) {
    if (o.jailed || o.hospital || g.waiting?.some(w => w.seat === index)) return false
    if ((detain || p.pos === 0 || p.pos === 20) && (o.immune || o.safeRoll)) return false
    return !move || o.pos !== p.pos
  }
  switch (item) {
    case 'tax': return o.cash > 0
    case 'steal': case 'copy': return o.items?.length > 0
    case 'skim': return !o.skimmer && Object.values(g.plots || {}).some(x => x.owner === o.id)
    case 'freeze': return !frozen(o)
    case 'halve': return !fixed(o) && !o.halve
    case 'parcel': case 'parcelPlus': return true
    default: return false
  }
}

function defenses(o) {
  const options = [o.spirit === 'snow' && '雪精灵', o.items?.includes('reflect') && '反弹',
    o.items?.includes('counter') && '反制'].filter(Boolean)
  return options.length ? ' · 可用' + options.join('、') : ''
}

function propertyTargets(s, item, use) {
  const {g, room, p, board} = s
  for (const [key, lot] of Object.entries(g.plots || {})) {
    const value = Number(key), owner = room.players.find(o => o.id === lot.owner)
    if (!owner || owner.out || (owner.id === p.id) !== ownProperty.has(item)) continue
    const label = tileName(board, value) + ' · ' + ((lot.level || 0) + 1) + ' 级'
    if (item === 'permit') {
      for (const {text, label: plan} of upgrades(s, value)) {
        use(label + ' → ' + plan, text ? {value, text} : {value})
      }
      continue
    }
    let detail = ''
    if (item === 'doubleRent') {
      if (active(owner, lot.sealedUntil) || active(owner, lot.doubleRentUntil)) continue
      if (g.rentBoostPct>0) {
        const before = rentInfo(board.tiles[value],lot,owner,g).rent
        const after = rentInfo(board.tiles[value],{...lot,doubleRentUntil:(owner.turns||0)+2},owner,g).rent
        if (after<=before) continue
        detail = ' · 租金 '+before+' → '+after
      }
    } else if (active(owner, lot.protectedUntil)) continue
    if (item === 'downgrade' && !lot.level) continue
    if (item === 'seal' && active(owner, lot.sealedUntil)) continue
    if (item === 'forceAuction') {
      const price = Math.ceil(g.quotes?.[value]?.price * 8 / 10)
      const bidder = room.players.some(o => o.id !== owner.id && !o.out && !frozen(o) &&
        (o.bot || (o.online && !o.auto)) && o.cash >= price + tax(g, o, value, price))
      if (!price || !bidder) continue
      detail = ' · 起拍 ' + price
    }
    use(label + detail + (owner.id === p.id ? '' : defenses(owner)), {value})
  }
}

function target(s, it, use) {
  const {p, board, room, g} = s, item = it.id
  if (ownProperty.has(item) || rivalProperty.has(item)) return propertyTargets(s, item, use)
  switch (item) {
    case 'shuffle': {
      // Hand indices refer to physical copies, even for duplicate cards.
      const hand = p.items, reserved = hand.indexOf(item)
      const name = i => '[' + i + '] ' + itemName(board, hand[i])
      for (let i = 0; i < hand.length; i++) {
        for (let j = i + 1; j < hand.length; j++) {
          if (i !== reserved && j !== reserved) use('弃 ' + name(i) + '、' + name(j), {extra: [i, j]})
        }
      }
      break
    }
    case 'reverse':
      if (p.remoteDice) return use('搭配遥控骰子 ' + remotePreview(s,p.remoteDice,true))
      return use(g.double ? '反向掷骰 · 翻倍骰 ×2' : it.desc)
    case 'double':
      return use(p.reverseArmed ? '反向掷骰 · 点数翻倍' : it.desc)
    case 'remote':
      for (let value = 1; value <= 6; value++) {
        use(remotePreview(s,value,p.reverseArmed), {value})
      }
      break
    case 'block':
      for (const tile of board.tiles) {
        const distance = Math.abs(tile.city - board.tiles[p.pos].city)
        const fee = 100 * Math.min(distance, 4 - distance)
        if (!g.blocks?.[tile.id] && (!fee || p.cash >= fee)) {
          use(tileName(board, tile.id) + ' · 建设费 ' + fee, {value: tile.id})
        }
      }
      break
    case 'street':
      board.cities.forEach(({name}, value) => {
        if (canRaiseRent(s, value)) use(name, {value})
      })
      break
    default:
      if (!it.target) return use(it.desc)
      room.players.forEach((o, value) => {
        if (!eligible(s, item, o, value)) return
        const warning = defenses(o)
        const benefit = item === 'tax' ? ' · 可征收 ' + Math.min(o.cash,120) :
          item === 'steal' ? ' · 对方有 ' + o.items.length + ' 张道具' :
          item === 'parcel' || item === 'parcelPlus' ? ' · ' +
            room.players.filter(player=>!player.out).length * (item === 'parcel' ? 3 : 5) + ' 次行动后到期' : ''
        use('第' + (value + 1) + '席 · ' + tileName(board, o.pos) + benefit + warning, {value}, !!warning)
      })
  }
}

export function inventory(s, add, {manual=true,version}={}) {
  if (!canPlayCard(s)) return
  for (const it of s.board.items || []) {
    if (!s.p.items?.includes(it.id) || !available(s, it.id)) continue
    // Exact payment leaves the player in the game. If the version probe
    // failed, rely on this server's item description, not the bundled book.
    const risk = it.id==='gift' && s.room.config.mode==='last' && s.p.cash<300 &&
      (version == null ? /12%\s*扣/.test(it.desc || '') : version>=89)
    if (risk && !manual) continue
    target(s, it, (label, args, defended) => {
      const score = !defended && ['tax','steal'].includes(it.id) ? 20 :
        ['gift','guard','cleanse','summon'].includes(it.id) ? 18 : 0
      const warning=s.g.finale?.start?'现金不足 300，开袋可能产生欠款，轮末仍需交费':'现金不足 300，开袋可能破产'
      add([it.name,risk && warning,label].filter(Boolean).join(' · '),
        'use', {item:it.id,...args}, risk ? -1 : score, risk)
    })
  }
}
