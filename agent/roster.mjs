import catalog from '../game/catalog.json' with {type:'json'}

// A player's account avatar and their seat's piece are independent.
export const pieces = Object.freeze(catalog.pieces)
export const stickers = Object.freeze(catalog.stickers)
const special = new Map(Object.entries(catalog.variants).map(([id,labels]) => [Number(id),Object.freeze(labels)]))
export const stickerLabels = id => special.get(id) || stickers

export function roster(c) {
  if (!c) return pieces
  const v=c.release
  const n=v?.iteration ?? ({V20261217_03_PUBLISH:64,V20261217_04_PUBLISH:65})[v?.version]
  if (n>=65) return pieces
  if (n===64) return pieces.slice(0,16)
  if (n || v?.version) return pieces.slice(0,15)
  // A version probe can fail independently of the WebSocket. Only infer
  // newer capacity when it is attested by a visible avatar or seat.
  const seen=Math.max(c.user?.avatar??-1,...(c.room?.players||[]).map(p=>p.piece??-1))
  return seen>=16 ? pieces : pieces.slice(0,seen===15?16:15)
}

export function freePiece(c,preferred,skip=new Set()) {
  const available = n=>!skip.has(n) && !c.room.players.some(p=>p.piece===n)
  const list=roster(c)
  if (Number.isInteger(preferred) && list[preferred] && available(preferred)) return preferred
  return list.findIndex((_,i)=>available(i))
}
