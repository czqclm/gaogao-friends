import test from 'node:test'
import assert from 'node:assert/strict'
import {fullBody, picture, miniature, pose, fallbackImage} from '../agent/gui/art.js'
import {pieces} from '../agent/roster.mjs'

test('portraits, idle art and body previews stay attached to the same piece number',()=>{
  for (const id of pieces.keys()) {
    assert.equal(fullBody(id),'art/piece-'+id+'.webp')
    assert(picture(id).includes('src="art/avatar-'+id+'.webp"'))
    for (const key of ['jump','spin','sway','signature']) {
      assert(pose(id,key).includes('src="art/gesture-'+id+'.webp"'))
      assert(pose(id,key).includes('class="pose '+key+'"'))
    }
    assert(miniature(id).includes('src="art/idle-'+id+'.webp"'))
  }
  for (const id of [undefined,null,-1,0.1,'0','../']) {
    assert.equal(fullBody(id),'icon.png')
    assert.equal(miniature(id),picture(id))
    assert.equal(pose(id,'spin'),picture(id))
    assert.doesNotMatch(picture(id),/art\//)
  }
})

test('a missing sprite falls back to a single image, then the application icon',()=>{
  assert.equal(pose(0,'\"><script>'),picture(0))
  const classes=new Set()
  const img={
    src:'art/idle-0.webp',hidden:false,getAttribute(){return this.src},
    closest(selector){return selector==='.sprite'?{classList:classes}:null},
    classList:{remove(){}}
  }
  fallbackImage(img)
  assert.equal(img.src,fullBody(0))
  assert(classes.has('still'))
  fallbackImage(img)
  assert.equal(img.src,'icon.png')
  fallbackImage(img)
  assert(img.hidden)
  const marker=new Set()
  const bad={...img,src:'art/gesture-12.webp',hidden:false,closest:s=>s==='.pose'?{classList:marker}:null}
  fallbackImage(bad)
  assert.equal(bad.src,fullBody(12))
  assert(marker.has('still'))
})
