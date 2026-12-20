// 底板和槽都是界面图元。幕布的透明投影保留棋盘底透过的亮度。
export const plate = /* glsl */ `
varying vec2 screen;
uniform float edge;
uniform vec3 tint;

float outside(vec2 p, vec2 radius) {
  vec2 q=abs(p)-radius;
  return max(q.x,q.y);
}
float shade(vec2 p, vec2 radius) {
  vec2 d=abs(p)-radius;
  vec2 cover=1.-smoothstep(vec2(-20.),vec2(20.),d);
  return cover.x*cover.y;
}
void main() {
  vec2 p=screen*vec2(440.,168.)-vec2(10.,12.);
  vec2 heading=p-vec2(97.95,28.95);
  vec2 body=p-vec2(210.,90.45);
  float top=outside(heading,vec2(80.,15.55));
  float base=outside(body,vec2(192.15,42.));
  float lift=.64*shade(heading,vec2(80.,15.55));
  float shadow=.64*shade(body,vec2(192.15,42.));
  vec3 c=vec3(0.);
  float a=1.-(1.-lift)*(1.-shadow);
  if (top<=0.) {
    float band=smoothstep(-16.,15.,heading.y);
    c=mix(vec3(.021,.114,.079),vec3(.015,.093,.059),band);
    c+=.004*step(.5,fract((p.x+p.y*.3)/22.));
    a=1.;
  }
  if (base<=0.) {
    float luminosity=.5+.5*cos(.065*p.x+.04*p.y);
    c=mix(vec3(.009,.047,.037),vec3(.017,.073,.055),luminosity);
    // 沿边走完一圈，保留末席到达前左边的开口。
    float arc=abs(body.y)>41. ? (body.y<0.?body.x+192.:660.-body.x)
                              : (body.x>0.?426.+body.y:894.-body.y);
    c=mix(c,tint,.018*step(-.8,base)*step(arc,936.*edge));
    a=1.;
  }
  gl_FragColor=vec4(c,a);
}`;

export const seat = /* glsl */ `
varying vec2 screen;
uniform vec3 tint;
void main() {
  vec2 p=(screen-.5)*vec2(72.5,72.3);
  vec2 d=vec2(36.25,36.15)-abs(p);
  float inner=min(d.x,d.y);
  vec3 c=vec3(.0024,.061,.037);
  // 很淡的短折线散布在槽的四边，中心留出加号。
  vec2 tile=floor((p+40.)/13.);
  vec2 cell=mod(p+40.,13.)-6.5;
  if(mod(tile.x+3.*tile.y,5.)<1.5 && inner<14.) {
    float line=min(max(abs(cell.x)-4.,abs(cell.y+2.)-1.),
                   max(abs(cell.y)-3.,abs(cell.x-3.)-1.));
    c+=vec3(.0009,.017,.012)*(1.-smoothstep(-.5,1.6,line));
  }
  vec2 crossPoint=abs(p);
  if(min(crossPoint.x,crossPoint.y)<4.7 && max(crossPoint.x,crossPoint.y)<19.3)
    c=vec3(.0014,.024,.015);
  // 描边内侧有一条暗缝，离边 3 像素处才恢复为柔光。
  c+=tint*.034*exp(-inner*.30);
  c*=1.-.48*exp(-pow(abs(inner-1.7)/.55,2.));
  c=mix(c,tint,1.-smoothstep(.86,1.47,inner));
  gl_FragColor=vec4(c,1.);
}`;

export const portraitShadow = /* glsl */ `
varying vec2 screen;
void main() {
  vec2 d=abs(screen-.5);
  float softness=1.-smoothstep(.382,.49,max(d.x,d.y));
  gl_FragColor=vec4(0.,0.,0.,.52*softness);
}`;

// 面板上的斜向反光，扫过顶部短牌后继续沿五格向右移动。
export const shine = /* glsl */ `
varying vec2 screen;
uniform float gleam, pitch;
uniform vec3 tint;
void main() {
  vec2 p=screen*vec2(384.,119.)+vec2(18.,13.4);
  if(p.y<48.5 && (p.x>178. || p.y>44.5))discard;
  float x=p.x+.855*(p.y-51.)-gleam;
  float diffuse=exp(-x*x/410.);
  float streak=exp(-x*x/45.)+.46*exp(-(x-14.)*(x-14.)/16.);
  float k=.056*diffuse+.028*streak;
  if (p.y>61. && p.y<118. && abs(mod(p.x-21.5,pitch)-pitch*.5)<min(27.,pitch*.36)) k*=1.15;
  gl_FragColor=vec4(tint,k);
}`;
