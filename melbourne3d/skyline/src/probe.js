// CubeCamera order is +X, -X, +Y, -Y, +Z, -Z. Layer 2 remains shared by
// all faces (sky). Layers 3..8 select faces for the street and traffic.
export const probeHeight=1.06
export const firstFaceLayer=3

// A 90-degree face intersects an axis-aligned box only if its furthest
// forward point reaches the nearest distance on both perpendicular axes.
// Offsets translate the box into probe space. Keep seams on both faces.
export function probeFaces(box,x,y,z,pad=.01){
  const a=box.min,b=box.max
  const left=-a.x-x+pad,right=b.x+x+pad
  const down=-a.y-y+pad,up=b.y+y+pad
  const front=-a.z-z+pad,back=b.z+z+pad
  const dx=Math.max(0,-left,-right),dy=Math.max(0,-down,-up),dz=Math.max(0,-front,-back)
  const yz=Math.max(dy,dz),xz=Math.max(dx,dz),xy=Math.max(dx,dy)
  return ((right>=yz?1:0)|(left>=yz?2:0)|(up>=xz?4:0)|(down>=xz?8:0)|
          (back>=xy?16:0)|(front>=xy?32:0))<<firstFaceLayer
}
