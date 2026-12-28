// Only the server-derived choice number goes back to the controller. Group
// filters and the opening picker never renumber an option.
export class ManualMenu {
  constructor(esc,button) {
    this.esc=esc
    this.button=button
  }
  reset() {
    this.scope=null
    this.review=null
  }
  select({group,talent,die,starter,risk}) {
    if (die!==undefined) this.die=die
    if (starter!==undefined) this.starter=starter
    if (talent!==undefined) this.talent=Number(talent)
    if (group!==undefined) this.group=group
    this.review=Number(risk) || null
  }
  render(r) {
    const {esc,button}=this
    const options=r?.options || []
    if (!options.length) { this.reset(); return '' }
    const scope=JSON.stringify([r.code,r.round,r.turn,r.phase])
    if (scope!==this.scope) {
      this.scope=scope
      this.talent=this.die=this.starter=undefined
      this.group=undefined
      this.review=null
    }
    if (r.rev!==this.rev) {
      this.rev=r.rev
      this.review=null
    }
    const action=(o,title=o.label,style='')=>button('act',title,[r.code,r.rev,o.choice].join('/'),style)
    if (options.every(o=>o.opening)) {
      const talents=[...new Map(options.map(({opening:o})=>[o.talent,o])).values()]
      if (!talents.some(t=>t.talent===this.talent)) this.talent=talents[0].talent
      // Keep the server-derived number for the exact combination. Clicking
      // any of the three groups only updates the preview on a new table.
      const rows=options.filter(o=>o.opening.talent===this.talent)
      const draft=!!rows[0].opening.starter
      const dice=draft ? [...new Map(rows.map(o=>[o.opening.dieId,o])).values()] : rows
      if (draft && !dice.some(o=>o.opening.dieId===this.die)) this.die=dice[0].opening.dieId
      const cards=draft ? rows.filter(o=>o.opening.dieId===this.die) : []
      const selected=cards.find(o=>o.opening.starter.id===this.starter) || cards[0]
      this.starter=selected?.opening.starter.id
      const subtitle=draft ? '三组各选一项，最后确认' : '选好后，点击骰子确认组合'
      const head='<div class="pick-heading">选天赋<small>'+subtitle+'</small></div><div class="opening-talents">'+
        talents.map(t=>'<button data-talent="'+t.talent+'" aria-pressed="'+(this.talent===t.talent)+'"><b>'+esc(t.name)+
          '</b><small>'+esc(t.description)+'</small></button>').join('')+
        '</div><div class="pick-heading">搭配 '+esc(dice[0].opening.name)+' 的骰子</div><div class="opening-dice">'+
        dice.map(o=>{
          const d=o.opening
          const past=o.label.split(' · ').slice(3).join(' · ')
          const attrs=draft ? 'data-die="'+esc(d.dieId)+'" aria-pressed="'+(d.dieId===this.die)+'"' :
            'data-op="act" data-value="'+esc([r.code,r.rev,o.choice].join('/'))+'"'
          return '<button '+attrs+'><b>'+esc(d.die)+
            '</b><span>'+esc([...d.faces].join(' '))+'</span><small>'+esc(d.detail)+(past?'<br>'+esc(past):'')+'</small></button>'
        }).join('')+'</div>'
      if (!draft) return head
      const pick=selected.opening
      return head+'<div class="pick-heading">选开局道具<small>确认后放入背包</small></div><div class="opening-items">'+
        cards.map(({opening:{starter:s}})=>'<button data-starter="'+esc(s.id)+'" aria-pressed="'+(this.starter===s.id)+'"><b>'+
          esc(s.name)+'</b><small>'+esc(s.grade || '道具')+'</small></button>').join('')+'</div>'+
        '<p class="starter-rule" aria-live="polite">'+esc(pick.starter.detail)+'</p>'+
        '<div class="opening-confirm">'+action(selected,'确认并掷双骰 · '+pick.name+' / '+pick.die+' / '+pick.starter.name,'primary')+'</div>'
    }
    const group=o=>o.group || '当前操作'
    const groups=['议价','当前操作','使用道具','更换骰子','发起交易'].filter(key=>options.some(o=>group(o)===key))
    if (!groups.includes(this.group) || groups[0]==='议价' && !this.hadOffer) this.group=groups[0]
    this.hadOffer=groups[0]==='议价'
    const selected=options.filter(o=>group(o)===this.group)
    const check=selected.find(o=>o.risk && o.choice===this.review)
    return (groups.length>1?'<div class="row wrap choose-group">'+groups.map(k=>
      '<button type="button" aria-pressed="'+(k===this.group)+'" data-group="'+esc(k)+'">'+esc(k)+' · '+options.filter(o=>group(o)===k).length+'</button>').join('')+'</div>':'')+
      (check?'<div class="risk-confirm" role="alert"><b>请确认这次操作</b><p>'+esc(check.label)+'</p><div class="row"><button data-risk="0">返回</button>'+
        action(check,'确认执行','trade-risk')+'</div></div>':
        '<div class="row wrap action-list">'+selected.map(o=>o.risk?
          '<button type="button" class="trade-risk" data-risk="'+o.choice+'">'+esc(o.label)+'</button>':action(o)).join('')+'</div>')
  }
}
