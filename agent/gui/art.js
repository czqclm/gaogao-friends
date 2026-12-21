const known = n => Number.isSafeInteger(n) && n >= 0
export const stand = n => known(n) ? 'art/piece-'+n+'.webp' : 'icon.png'

export function picture(n) {
  return known(n) ? '<img class="portrait" alt="" src="art/avatar-'+n+'.webp">' : '<img alt="" src="icon.png">'
}

export function miniature(n) {
  return known(n) ? '<span class="sprite"><img alt="" src="art/idle-'+n+'.webp"></span>' : picture(n)
}

export function fallbackImage(img) {
  if (img.closest('#reactions')) {
    img.hidden = true // Keep the sticker label readable.
    return
  }
  const src=img.getAttribute('src')
  const id=src?.match(/^art\/(?:avatar|idle)-(\d+)\.webp$/)?.[1]
  if (id) {
    // A still image must never be cropped as a sheet of four frames.
    img.closest('.sprite')?.classList.add('still')
    img.classList.remove('portrait')
    img.src=stand(Number(id))
  } else if (src!=='icon.png') img.src='icon.png'
  else img.hidden=true
}
