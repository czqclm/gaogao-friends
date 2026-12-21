import test from 'node:test'
import assert from 'node:assert/strict'
import {stand, picture, miniature, fallbackImage} from '../agent/gui/art.js'
import {pieces} from '../agent/roster.mjs'

test('portraits, idle art and standees stay attached to the same piece number',()=>{
  for (const id of pieces.keys()) {
    assert.equal(stand(id),'art/piece-'+id+'.webp')
    assert(picture(id).includes('src="art/avatar-'+id+'.webp"'))
    assert(miniature(id).includes('src="art/idle-'+id+'.webp"'))
  }
  for (const id of [undefined,null,-1,0.1,'0','../']) {
    assert.equal(stand(id),'icon.png')
    assert.equal(miniature(id),picture(id))
    assert.doesNotMatch(picture(id),/art\//)
  }
})

test('a missing sprite falls back to a single image, then the application icon',()=>{
  const classes=new Set()
  const img={
    src:'art/idle-0.webp',hidden:false,getAttribute(){return this.src},
    closest(selector){return selector==='.sprite'?{classList:classes}:null},
    classList:{remove(){}}
  }
  fallbackImage(img)
  assert.equal(img.src,stand(0))
  assert(classes.has('still'))
  fallbackImage(img)
  assert.equal(img.src,'icon.png')
  fallbackImage(img)
  assert(img.hidden)
})
