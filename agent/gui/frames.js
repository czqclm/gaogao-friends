// Each window acknowledges the last full or incremental view it actually
// rendered. A missed reply, account switch or reload gets a full snapshot.
function fields(source,previous) {
  const next={}, changed={}
  for (const [key,value] of Object.entries(source)) {
    const signature=typeof value==='object'?JSON.stringify(value):value
    next[key]=signature
    if (!previous || !Object.hasOwn(previous,key) || signature!==previous[key]) changed[key]=value
  }
  return {next,changed}
}

export class ViewStream {
  serial=0
  send(view,since) {
    const {room,...rest}=view
    const same=this.serial && since===this.serial && this.tab===view.tab && this.selected===view.selected
    const sameRoom=same && room && room.code===this.code
    const header=fields(rest,same?this.header:null)
    const body=room && fields(room,sameRoom?this.body:null)
    this.header=header.next
    this.body=body?.next
    this.tab=view.tab
    this.selected=view.selected
    this.code=room?.code
    const cursor=++this.serial
    if (!same) return {...view,cursor}
    return {cursor,since,patch:header.changed,room:body?.changed,mergeRoom:!!sameRoom}
  }
}

export function applyView(previous,data) {
  if (!data.patch) return data
  if (previous?.cursor!==data.since) throw Error('正在重新同步界面')
  const room=data.mergeRoom?{...previous.room,...data.room}:data.room
  return {...previous,...data.patch,room,cursor:data.cursor}
}
