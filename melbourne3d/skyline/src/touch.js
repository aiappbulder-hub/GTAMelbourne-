// An iPad can identify itself as a Mac. A touch screen alone does not make a PC a phone.
export function useTouch(nav, media) {
  const ua = nav.userAgent || ''
  if (nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile|Silk\//i.test(ua)) return true
  if (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1) return true
  if (/Windows NT|CrOS|Macintosh|X11/i.test(ua)) return false
  return media('(pointer: coarse)').matches && !media('(hover: hover)').matches
}

export const mobile = useTouch(navigator, q => matchMedia(q))

export function bindPedals(root) {
  const pointers = new Map()
  const down = new Set()
  const buttons = [...root.querySelectorAll('[data-key]')]

  function update() {
    down.clear()
    for (const el of pointers.values()) down.add(el.dataset.key)
    for (const el of buttons) el.classList.toggle('pressed', down.has(el.dataset.key))
  }
  function clear() {
    pointers.clear()
    update()
  }
  function release(e) {
    if (pointers.delete(e.pointerId)) update()
  }
  if (mobile) {
    root.addEventListener('contextmenu', e => e.preventDefault())
    root.addEventListener('pointerdown', e => {
      const el = e.target.closest('[data-key]')
      if (!el || e.button !== 0) return
      e.preventDefault()
      if (el.hasPointerCapture(e.pointerId) === false) {
        try { el.setPointerCapture(e.pointerId) } catch { /* Window also handles release. */ }
      }
      pointers.set(e.pointerId, el)
      update()
    })
    // Slide between steering buttons or pedals without lifting the other thumb.
    root.addEventListener('pointermove', e => {
      const from = pointers.get(e.pointerId)
      if (!from) return
      const to = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-key]')
      if (to && to !== from && from.parentElement === to.parentElement) {
        pointers.set(e.pointerId, to)
        update()
      }
    })
    root.addEventListener('lostpointercapture', release)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('orientationchange', clear)
    window.addEventListener('pagehide', clear)
  }
  return {down, clear}
}
