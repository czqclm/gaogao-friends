// The durable JSONL remains the source of truth. The model only needs the
// first and final round plus the four largest changes in relative position.
import {openSync,readSync,fstatSync,closeSync,createReadStream} from 'node:fs'
import {createInterface} from 'node:readline'

const clip=(s,n)=>[...s].slice(0,n).join('')
function parse(line) {
  try { return JSON.parse(line) }
  catch { return null }
}

// On resume look backwards for the last complete snapshot. Lines can span
// reads, including in the middle of a UTF-8 character.
export function lastSnapshot(file) {
  const fd=openSync(file,'r')
  try {
    let end=fstatSync(fd).size, tail=Buffer.alloc(0)
    while (end>0) {
      const size=Math.min(32768,end)
      end-=size
      const part=Buffer.alloc(size)
      const bytes=readSync(fd,part,0,size,end)
      const data=Buffer.concat([part.subarray(0,bytes),tail])
      let right=data.length
      while (right>0) {
        const left=data.lastIndexOf(10,right-1)
        if (left<0 && end>0) break
        const row=parse(data.toString('utf8',left+1,right))
        if (row?.cursor!=null && row.metrics && Number.isFinite(row.rev)) return row
        right=left
      }
      tail=data.subarray(0,right)
    }
  } finally { closeSync(fd) }
}

export class ReviewTimeline {
  best=[]
  addEvent(line) {
    const events=this.current.主要事件
    if (events.length===12) events.shift()
    events.push(line)
  }
  add(frame) {
    if (!frame) return
    if (frame.action?.action==='trade' && frame.pricing && frame.status==='已执行' && this.current) {
      const {建议补差,实际补差,价格风险}=frame.pricing
      const action=frame.action.item==='accept'?'接受报价':'发出报价'
      this.addEvent(action+'，补差 '+实际补差+'，建议 '+建议补差+(价格风险?'，偏差超过 20%':''))
    }
    const {round,players,me,logs}=frame
    const worth=players?.[me-1]?.[3]
    if (!round || !Array.isArray(players) || !Number.isFinite(worth)) return
    const rivals=players.filter((p,i)=>i!==me-1 && Number.isFinite(p?.[3])).map(p=>p[3])
    const gap=rivals.length ? worth-Math.max(...rivals) : 0
    const start=()=>({轮:round,起始净资产:worth,净资产:worth,领先差:gap,最低领先差:gap,最高领先差:gap,主要事件:[]})
    const current=this.current ??= start()
    const delta=worth-current.净资产
    current.净资产=worth
    current.最低领先差=Math.min(current.最低领先差,gap)
    current.最高领先差=Math.max(current.最高领先差,gap)
    current.领先差=gap
    for (const event of Array.isArray(logs)?logs:[]) {
      if (typeof event!=='string' || !event.includes('第'+me+'席') || /开局掷出|位行动|https?:|sk-|#key=/i.test(event)) continue
      this.addEvent(clip(event.replaceAll('（快速通行）','（按剩余步数自动快速通行）'),80))
    }
    if (delta) this.addEvent('本次结算净资产'+(delta>0?'+':'')+delta+'，领先差'+gap)
    // A transition contains the preceding turn's settlement.
    if (current.轮===round) return
    if (!this.first) this.first=current
    else {
      const weight=Math.abs(worth-current.起始净资产)+current.最高领先差-current.最低领先差+Math.abs(gap-this.previousGap)
      this.best.push({weight,current})
      this.best.sort((a,b)=>b.weight-a.weight)
      if (this.best.length>4) this.best.pop()
    }
    this.previousGap=gap
    this.current=start()
  }
  selected() {
    return [this.first,...this.best.map(x=>x.current),this.current].filter(Boolean)
      .sort((a,b)=>a.轮-b.轮).map(r=>({...r,主要事件:clip(r.主要事件.join('；'),360)}))
  }
  static async fromFile(file,signal) {
    const timeline=new ReviewTimeline()
    const input=createReadStream(file,{encoding:'utf8',signal})
    const lines=createInterface({input,crlfDelay:Infinity})
    try {
      for await (const line of lines) timeline.add(parse(line))
      signal?.throwIfAborted()
      return timeline
    } finally {
      lines.close()
      input.destroy()
    }
  }
}
