import catalog from '../game/catalog.json' with {type:'json'}

// A player's account avatar and their seat's piece are independent.
export const pieces = Object.freeze(catalog.pieces)
export const stickers = Object.freeze(catalog.stickers)
const special = new Map(Object.entries(catalog.variants).map(([id,labels]) => [Number(id),Object.freeze(labels)]))
export const stickerLabels = id => special.get(id) || stickers

export const signatures = Object.freeze(catalog.signatures)
export const gestures = Object.freeze({jump:'跳跃',spin:'旋转',sway:'左右摇',signature:'招牌动作'})
export function iteration(v) {
  if (Number.isInteger(v?.iteration)) return v.iteration
  const known=v?.version && catalog.updates.find(e=>e.version===v.version)
  return known ? Number(known.id.slice(1)) : undefined
}

export function gestureLabel(piece,item) {
  if (item==='signature' && Number.isInteger(piece) && signatures[piece]) return signatures[piece]
  return Object.hasOwn(gestures,item) ? gestures[item] : ''
}

export function gestureMenu(c) {
  const p=c?.me
  if (!p || !c.room?.game || !Number.isInteger(p.piece) || !pieces[p.piece]) return []
  const items=['jump','spin','sway']
  if (iteration(c.release)>=81) items.push('signature')
  return items.map(item=>({item,label:gestureLabel(p.piece,item)}))
}

export function roster(c) {
  if (!c) return pieces
  const v=c.release
  const n=iteration(v)
  if (n>=79) return pieces
  if (n>=65) return pieces.slice(0,30)
  if (n===64) return pieces.slice(0,16)
  if (n || v?.version) return pieces.slice(0,15)
  // A version probe can fail independently of the WebSocket. Only infer
  // newer capacity when it is attested by a visible avatar or seat.
  const seen=Math.max(c.user?.avatar??-1,...(c.room?.players||[]).map(p=>p.piece??-1))
  if (seen>=30) return pieces
  return pieces.slice(0,seen>=16?30:seen===15?16:15)
}

export function freePiece(c,preferred,skip=new Set()) {
  const available = n=>!skip.has(n) && !c.room.players.some(p=>p.piece===n)
  const list=roster(c)
  if (Number.isInteger(preferred) && list[preferred] && available(preferred)) return preferred
  return list.findIndex((_,i)=>available(i))
}
