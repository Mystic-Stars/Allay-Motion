// 中区向舞台中心收束，栏内纹理跟着栏边缘滑动。满幕窗口内即使替图有孔也不透底。
export const fragment = /* glsl */ `
varying vec2 vUv;
uniform vec2 uStage, uCenter;
uniform float uCover, uBars, uUnit, uTile;
uniform bool uFull, uDirt, uHeader;
uniform sampler2D uTexture;
uniform vec3 uColor;
void main() {
  vec2 size = uStage/uUnit;
  vec2 p = vec2(vUv.x,1.-vUv.y)*size;
  float d = distance(p,uCenter);
  float a = uFull ? 1. : 1.-smoothstep(uCover-1.,uCover+1.,d);
  float upper = p.y - 61.*uBars;
  if (uHeader && upper >= 0.) discard;
  float lower = size.y-77.*uBars-p.y;
  float gap = min(upper,lower);
  vec2 uv = (p-size*.5)/uTile+.5;
  if (gap<0.) uv = vec2((p.x-.5*size.x)/59.8+.5,(upper<0.?upper:-lower)/59.8);
  vec4 texel = texture2D(uTexture,fract(uv*vec2(1.,-1.)));
  vec3 dirt = mix(vec3(.22,.11,.055),texel.rgb,uDirt ? texel.a : 0.);
  vec3 base = uColor*(vec3(.28,.35,.26)+dirt*vec3(2.38,4.08,10.38));
  vec3 bar = dirt*vec3(.17,.097,.077)+vec3(.0034,.0029,.00042);
  vec3 rgb = gap<0. ? bar : base*(1.-uBars*.52*(1.-smoothstep(0.,22.,gap)));
  gl_FragColor = vec4(rgb,a);
}`;

// 圆角框与文字共用同一变换，圆角不再用一串重叠的方块拼接。
export const outlineFragment = /* glsl */ `
varying vec2 vUv;
uniform vec3 uSelected;
uniform float uMix, uOpacity;
void main() {
  vec2 q = abs((vUv-.5)*vec2(328.,85.))-vec2(152.8,31.4);
  float edge = length(max(q,0.))+min(max(q.x,q.y),0.)-8.;
  float aa = max(.01,fwidth(edge)*.5);
  float alpha = 1.-smoothstep(1.28-aa,1.28+aa,abs(edge));
  gl_FragColor = vec4(mix(vec3(1.),uSelected,uMix),uOpacity*alpha);
}`;

// 服务器徽记槽。用独立 UV 避免圆角边框随替图拉伸，空槽露出中区底纹。
export const badgeFragment = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uBadge;
uniform bool uHasBadge;
uniform float uOpacity;
void main(){
  vec2 p=(vUv-.5)*54.;
  vec2 q=abs(p);
  float edge=max(q.x,q.y)-26.8;
  if(min(q.x,q.y)>24.2) discard;
  if(edge>0.) discard;
  vec4 fill = texture2D(uBadge,vUv);
  if(!uHasBadge) fill=vec4(0.);
  if(edge> -2.25){
    vec3 c = vec3(.01,.92,1.);
    if(abs(p.x)<17.) c = p.y>0.?vec3(1.,.075,.92):vec3(1.,.52,.035);
    if(abs(p.y)<14.) c = p.x>0.?vec3(1.,.8,.08):vec3(.88,.055,1.);
    if(min(q.x,q.y)>20.) c=vec3(.015,.85,1.);
    if(abs(q.x-15.)<1.7 || abs(q.y-14.)<1.4 || min(q.x,q.y)>23.) c=vec3(1.);
    fill=vec4(c,1.);
  }
  gl_FragColor=vec4(fill.rgb,fill.a*uOpacity);
}`;
