import { iteration } from './roster.mjs'

// Use the connected server's rules, including when switching to an older host.
export const newPricing = c => iteration(c.release) >= 76
export const allCardsTradable = c => iteration(c.release) >= 86

// The original seller/buyer roles survive every change of speaker.
export function cardValue(price, owner, initiator) {
  return Math.round(price * (owner === initiator ? 7 : 13) / 10)
}

// Signed from the acting seat: positive means paying. Intersect the allowed
// deviation with both seats' budgets after tax, without changing the reference.
export function offerRange(reference, mine, theirs) {
  const radius = Math.floor(Math.abs(reference) / 2)
  const min = Math.max(reference - radius, -theirs, -9999)
  const max = Math.min(reference + radius, mine, 9999)
  return min <= max ? {min, max} : null
}

export function comparison(reference, cash) {
  const suggested = Math.abs(reference), amount = Math.abs(cash)
  const result = {建议补差:suggested, 实际补差:amount}
  const difference = Math.abs(cash - reference)
  if (difference * 2 > suggested) result.价格风险 = '价格风险，超出允许范围，请重新报价'
  else if (difference * 5 > suggested) {
    result.价格风险 = '价格风险，补差偏' + (amount > suggested ? '高' : '低') + '，偏离建议价超过 20%'
  }
  return result
}

// Historical offers must use the market price recorded on their own bills.
// Expose only numbers and a warning to the model, never the underlying IDs.
export function publicPrice(c, offer, bid) {
  if (!newPricing(c)) return
  const initiator = offer.initiator || offer.from
  const values = [bid.give, bid.ask].map((bag,i)=>{
    const price = bag.item ? c.board.items.find(it=>it.id===bag.item)?.price : 0
    const market = bag.plot ? bid.bill?.[i]?.market : 0
    return market + cardValue(price, i ? bid.to : bid.from, initiator)
  })
  if (!values.every(Number.isSafeInteger)) return
  return comparison(values[1]-values[0], (bid.give.cash || 0)-(bid.ask.cash || 0))
}
