const known = n => Number.isSafeInteger(n) && n >= 0
export const fullBody = n => known(n) ? 'art/piece-'+n+'.webp' : 'icon.png'

export function picture(n) {
  return known(n) ? '<img class="portrait" alt="" src="art/avatar-'+n+'.webp">' : '<img alt="" src="icon.png">'
}

export function miniature(n) {
  return known(n) ? '<span class="sprite"><img alt="" src="art/idle-'+n+'.webp"></span>' : picture(n)
}

export function pose(n,item) {
  if (!known(n) || !['signature','jump','spin','sway'].includes(item)) return picture(n)
  return '<span class="pose '+item+'" aria-hidden="true"><img alt="" src="art/gesture-'+n+'.webp"></span>'
}

export function fallbackImage(img) {
  if (img.closest('#reactions')) {
    img.hidden = true // Keep the sticker label readable.
    return
  }
  const src=img.getAttribute('src')
  const id=src?.match(/^art\/(?:avatar|idle|gesture)-(\d+)\.webp$/)?.[1]
  if (id) {
    // A still image must never be cropped as a sprite sheet.
    img.closest('.sprite')?.classList.add('still')
    img.closest('.pose')?.classList.add('still')
    img.classList.remove('portrait')
    img.src=fullBody(Number(id))
  } else if (src!=='icon.png') img.src='icon.png'
  else img.hidden=true
}
