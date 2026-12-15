// Decide once at startup. Attaching a mouse to a tablet, rotating the
// screen or plugging in a controller must not change loaded geometry.
const device=globalThis.navigator
const agent=device?.userAgent||''
const touch=(device?.maxTouchPoints||0)>0
export const isMobile=!!(device?.userAgentData?.mobile||
  /Android|iPhone|iPad|iPod|Mobile/i.test(agent)||
  (touch&&(/Macintosh/i.test(agent)||
    (!/Windows|CrOS/i.test(agent)&&globalThis.matchMedia?.('(pointer: coarse) and (hover: none)').matches))))
