// Kestrel survey, 1200 x 800. The rectangles are entirely inside bare rock.
// "Beds" above the entrance are thin and oblique. "Faces" at the right are
// vertical slabs. Project each in its geological direction in world metres.
// A patch ends at zero weight. Derivatives are taken before cell selection,
// which prevents both mip seams and fetching the road or the sky at distance.
export const rockSurvey = `
uniform sampler2D cragSurvey;
vec3 stonePatch(vec2 grid, vec2 cell, vec2 dx, vec2 dy, bool beds) {
  vec3 q=fract(cell.xyx*vec3(.1331,.1713,.1417));
  q+=dot(q,q.yzx+19.19);
  vec3 r=fract((q.xxy+q.yzz)*q.zyx);
  float split=step(.49,r.x);
  vec2 anchor=beds?mix(vec2(571.,398.),vec2(705.,310.),split)
                  :mix(vec2(938.,221.),vec2(1062.,286.),split);
  vec2 span=beds?mix(vec2(40.,36.),vec2(70.,100.),split)
                :mix(vec2(102.,170.),vec2(119.,188.),split);
  // The photo loader flips Y. Up in the local tangent frame is up on the cliff.
  vec2 mid=vec2(anchor.x,800.-anchor.y);
  vec2 scale=(.79+.13*r.y)*span/vec2(1200.,800.);
  float pitch=(r.z-.5)*.23;
  mat2 rockUV=mat2(1.,pitch,-pitch,1.);
  vec2 uv=mid/vec2(1200.,800.)+(rockUV*(grid-cell))*scale;
  return textureGrad(cragSurvey,uv,(rockUV*dx)*scale,(rockUV*dy)*scale).rgb;
}
vec3 faultField(vec2 metres, bool beds) {
  vec2 grid=metres/(beds?vec2(1.94,2.5):vec2(3.75,5.6));
  vec2 dx=dFdx(grid),dy=dFdy(grid);
  vec2 cell=floor(grid);
  vec2 a=fract(grid),b=step(a.y,a.x)>0.?vec2(1.,0.):vec2(0.,1.);
  vec3 w=vec3(1.-max(a.x,a.y),abs(a.x-a.y),min(a.x,a.y));
  w*=w; w/=max(.001,w.x+w.y+w.z);
  return stonePatch(grid,cell,dx,dy,beds)*w.x
        +stonePatch(grid,cell+b,dx,dy,beds)*w.y
        +stonePatch(grid,cell+vec2(1.),dx,dy,beds)*w.z;
}
vec3 cragAlbedo(vec3 p,vec3 n,vec3 mineral,float variation){
  vec2 vertical=vec2(p.z+.18*p.x-.07*p.y,p.y+.084*p.z);
  vec2 folded=vec2(p.x-.16*p.z,p.y-.145*p.x+.12*p.z);
  vec3 faces=faultField(vertical,false);
  vec3 ledges=faultField(folded,true);
  float across=smoothstep(.05,.91,abs(n.z)+.22*(variation-.5));
  vec3 deposit=mix(faces,ledges,across);
  deposit=mix(vec3(dot(deposit,vec3(.27,.62,.11))),deposit,.73);
  float grain=dot(mineral,vec3(.22,.63,.15));
  float slope=smoothstep(.55,.97,abs(n.y));
  vec3 stone=deposit*(.38+.47*variation+min(grain*3.26,1.07));
  vec3 floorRock=mineral*vec3(.69,.78,.70);
  return mix(.009+stone,floorRock,.14+.79*slope);
}
`
