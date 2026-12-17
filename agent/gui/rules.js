// The server supplies the current config. Never change an existing room's
// mode simply because a newer release changes new-room defaults.
export const modes=Object.freeze({last:'破产淘汰',rounds:'固定轮数',time:'限时对局'})

export function modeTitle({mode,rounds,minutes}) {
  if (!Object.hasOwn(modes,mode)) return '赛制待确认'
  if (mode==='rounds' && Number.isInteger(rounds)) return '固定 '+rounds+' 轮'
  if (mode==='time' && Number.isInteger(minutes)) return '限时 '+minutes+' 分钟'
  return modes[mode]
}

export function roomConfig(current,{mode,rounds,minutes,seconds}) {
  if (mode===undefined) {
    if (rounds!==undefined) mode='rounds' // Legacy MCP and CLI forms.
    else if (seconds!==undefined && minutes===undefined) mode=current.mode
    else throw Error('请选择要更改的赛制或每次操作秒数')
  }
  if (!Object.hasOwn(modes,mode)) throw Error('赛制请选择 last、rounds 或 time')
  if (rounds!==undefined && mode!=='rounds' || minutes!==undefined && mode!=='time') throw Error('轮数仅适用于固定轮数，分钟仅适用于限时对局')
  const next={...current,mode}
  for (const [key,n,label,min,max] of [['rounds',rounds,'轮数',1,300],['minutes',minutes,'分钟',1,240],['seconds',seconds,'每次操作秒数',5,300]]) {
    if (n!==undefined) next[key]=n
    if (!Number.isInteger(next[key]) || next[key]<min || next[key]>max) throw Error(label+'应为 '+min+'～'+max+' 的整数')
  }
  return next
}

export function parseRules(args) {
  const [first,...tail]=args
  const mode=Object.hasOwn(modes,first)?first:'rounds'
  const params=first===mode?tail:args
  const valid=mode==='last'?params.length<=1:params.length>=1&&params.length<=2
  if (!valid || params.some(x=>!/^\d+$/.test(x))) throw Error('请使用 rules last [秒数]、rules rounds 轮数 [秒数] 或 rules time 分钟 [秒数]')
  const [n,seconds]=params.map(Number)
  return mode==='last'?{mode,seconds:n}:mode==='time'?{mode,minutes:n,seconds}:{mode,rounds:n,seconds}
}
