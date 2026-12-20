// 坐标以原片 640×360 的左上角为原点。三个阶梯在不同高度收进外壳。
export const windowPanel = /* glsl */ `
varying vec2 screen;
uniform vec3 red;
uniform float pitch;
uniform vec2 symbolCell;
float blur(vec2 p, vec2 h) {
  vec2 ramp=1.-smoothstep(vec2(-17.),vec2(17.),abs(p)-h);
  return ramp.x*ramp.y;
}
bool band(vec2 p,float left,float right,float top,float bottom) {
  return p.x>=left && p.x<right && p.y>=top && p.y<bottom;
}
vec3 well(vec2 p, vec2 size, bool vacant) {
  vec3 color=vec3(.429,0.,.00304);
  if(vacant) {
    // 两像素阶梯角，斜杠与外圈在左上和右下相接。
    vec2 k=floor((p-size*.5+vec2(0.,.4))/symbolCell+.5);
    vec2 a=abs(k);
    bool octagon=max(a.x,a.y)<=6.5 && a.x+a.y<=10.5;
    if(octagon && (max(a.x,a.y)>4.5 || abs(k.x-k.y)<1.5))
      color=vec3(.25,0.,.0006);
  }
  if(p.x<3.25 || p.y<3.05) {
    color=vec3(.113,0.,0.);
    if(p.x>size.x-3. || p.y>size.y-3.) color=vec3(.36,0.,.003);
  } else if(p.x>size.x-3.1 || p.y>size.y-3.15) {
    color=vec3(.855,.0085,.062);
  }
  return color;
}
void main() {
  vec2 p=screen*vec2(390.,186.)-vec2(6.,6.);
  float upper=blur(p-vec2(105.4,35.),vec2(89.4,20.7));
  float lower=blur(p-vec2(188.7,107.),vec2(172.6,51.9));
  // 底边下方比右侧更暗，沿底边单独延长衰减。
  float tail=smoothstep(150.,159.,p.y)*(1.-smoothstep(159.,175.,p.y));
  float a=(.693+.047*tail)*(upper+(1.-upper)*lower);
  vec3 c=vec3(0.);
  float l=16.1+(p.y<17.6?6.2:p.y<20.9?3.1:p.y<148.6?0.:p.y<151.9?3.1:p.y<155.1?6.2:9.3);
  float r=195.-(p.y<17.6?6.6:p.y<20.9?3.2:0.);
  if(p.y>=55.2) {
    r=361.5-(p.y<58.6?10.5:p.y<61.8?7.1:p.y<65.1?3.5:p.y<151.8?0.:p.y<155.1?3.5:7.1);
  }
  if(band(p,l,r,14.35,158.8)) {
    a=1.;
    if(band(p,l+3.1,r-3.45,17.6,155.15) && (p.x<192. || p.y>58.5)) c=red*vec3(.233, .23, .25);
    float inset=p.y<20.9 || p.y>145.3?3.1:0.;
    float tab=p.y<20.9?188.5:191.7;
    float right=p.y<58.6?tab:p.y<61.8?347.5:p.y<65.1?350.5:p.y<145.3?350.5:347.;
    if(band(p,19.2+inset,right,17.6,148.45)) {
      c=red;
      bool ridge=p.x<25.4 || p.y<23.6 || (p.x>185.5 && p.y<64.7);
      if(ridge)c+=vec3(.029,.003,.026);
    }
    if(band(p,34.1,176.4,32.25,65.1)) c=well(p-vec2(34.1,32.25),vec2(142.3,32.85),false);
    if(band(p,34.1,338.9,75.55,136.65))
      c=well(vec2(mod(p.x-34.1,pitch),p.y-75.55),vec2(pitch,61.1),true);
  }
  gl_FragColor=vec4(c,a);
}`;

export const faceShadow = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 d=abs(screen-.5);
  gl_FragColor=vec4(0.,0.,0.,.42*(1.-smoothstep(.39,.5,max(d.x,d.y))));
}`;

// 亮纹在凹槽内沿对角线掠过，壳面反光更弱。
export const sweep = /* glsl */ `
varying vec2 screen;
uniform float gleam;
uniform float occupied;
uniform float pitch;
void main(){
  vec2 p=screen*vec2(331.,130.7)+vec2(19.2,17.6);
  if(p.x>191.6 && p.y<58.6)discard;
  float x=p.x+.90*(p.y-81.)-gleam;
  float strength=exp(-x*x/1560.);
  bool row=p.y>75.5 && p.y<136.6 && p.x>34.1 && p.x<338.9;
  bool tab=p.y>32. && p.y<65. && p.x>34. && p.x<176.;
  float d=abs(mod(p.x-34.1,pitch)-pitch*.5);
  bool face=row && p.x<34.1+pitch*occupied && d<.36*pitch && abs(p.y-105.)<22.;
  vec3 color=face?vec3(1.,.22,.28):vec3(1.,.012,.035);
  float light=face ? .1 : (row || tab ? .31 : .112);
  gl_FragColor=vec4(color,strength*light);
}`;
