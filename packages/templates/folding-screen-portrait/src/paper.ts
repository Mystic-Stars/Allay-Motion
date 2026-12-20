export const mask = /* glsl */ `
varying vec2 screen;
uniform float aperture;
uniform vec2 span;
uniform vec3 base;
void main() {
  vec2 p=(screen-.5)*span+vec2(320.,180.);
  if(length(p-vec2(176.,158.8))<aperture && min(min(p.x,640.-p.x),min(p.y,360.-p.y))>=0.)discard;
  gl_FragColor=vec4(base,1.);
}`;

export const paper = /* glsl */ `
varying vec2 screen;
uniform float radius, lean, foot, footX, alpha, reach;
uniform bool hasHelmet;
uniform vec3 sun, rose;
float box(vec2 p, vec2 h) {
  vec2 q=abs(p)-h;
  return max(q.x,q.y);
}
void main() {
  vec2 p=screen*vec2(640.,360.);
  vec2 q=p-vec2(178.15,157.25);
  vec3 c=vec3(.9-.127*length((p-vec2(320.,180.))/350.));
  float discMask=1.-smoothstep(radius-.48,radius+.48,length(q));
  // 在显示颜色之间插值，再转回引擎线性空间，避免盘面中段偏蓝。
  float t=clamp(.5+q.y/(2.*max(1.,radius)),0.,1.);
  vec3 disc=pow(mix(pow(sun,vec3(.454545)),pow(rose,vec3(.454545)),t),vec3(2.2));
  disc+=vec3(0.,0.,.008)*4.*t*(1.-t);
  // 两行交错的方形网点，中央两排最亮。
  vec2 dotPos=p-vec2(259.9,110.9);
  float row=floor(dotPos.y/14.15+.5);
  dotPos.x+=mod(row,2.)*19.;
  vec2 pixel=mod(dotPos+vec2(19.,7.075),vec2(38.,14.15))-vec2(19.,7.075);
  float spot=1.-smoothstep(1.5,2.45,max(abs(pixel.x),abs(pixel.y)));
  float density=(1.-smoothstep(43.,89.,abs(p.y-153.)))*.135;
  disc=mix(disc,vec3(1.),spot*density);
  c=mix(c,disc,discMask);

  // 脚底投向左上方。腰部、头部和手臂末端各自随动作偏移。
  vec2 floorPoint=p-vec2(footX,foot);
  vec2 s=floorPoint;
  s.x-=s.y*1.06;
  float shadow=box(s+vec2(2.,16.),vec2(26.,16.));
  shadow=min(shadow,box(s+vec2(5.+lean*.55,41.),vec2(31.,14.)));
  if(hasHelmet) {
    vec2 cap=abs(floorPoint+vec2(78.+lean*.84,63.));
    float brim=max(max(cap.x-33.,cap.y-8.),cap.x+2.6*cap.y-43.);
    shadow=min(shadow,brim);
  } else {
    // 方头沿躯干的投射方向倾斜，底边与肩部重叠一像素。
    shadow=min(shadow,box(s+vec2(10.+lean*.84,62.),vec2(21.,8.)));
  }
  vec2 hand=floorPoint+vec2(69.+32.*reach+lean,48.+reach*3.);
  hand.y-=hand.x*.125;
  shadow=min(shadow,box(hand,vec2(7.+19.*reach,5.5)));
  float footprint=1.-smoothstep(-.8,.55,shadow);
  c*=1.-mix(.225,.326,discMask)*alpha*footprint;
  gl_FragColor=vec4(c,1.);
}`;

export const rules = /* glsl */ `
varying vec2 screen;
uniform vec3 ink;
uniform float line, rules, tag, outline, border, note, picture, photoOffset, button, matAlpha;
uniform sampler2D image;
uniform vec2 startUv, deltaUv;
uniform bool loaded;
float box(vec2 p,vec2 h) {
  vec2 q=abs(p)-h;
  return length(max(q,0.))+min(max(q.x,q.y),0.);
}
float stroke(float d,float w) { return 1.-smoothstep(w-.32,w+.32,abs(d)); }
void main() {
  vec2 p=screen*vec2(640.,360.);
  vec3 c=ink;
  float a=stroke(p.y-29.8,.84)*step(436.4,p.x)*step(p.x,436.4+line);
  vec2 title=p-vec2(508.3,77.55);
  float frame=box(title,vec2(68.5,7.5))-6.;
  if(frame<1. && border>0.) {
    // 上下两道线分头走，拐过圆角再合上短边。
    float path=title.y<0. ? (75.-title.x)/300. : .5+(75.+title.x)/300.;
    float traced=step(path,border);
    float pen=stroke(frame,.87)*traced;
    c=mix(vec3(.974),ink,pen);
    a=max(pen,smoothstep(.55,1.,border));
  }
  float mid=abs(p.y-176.6);
  if(abs(mid-47.3)<30.*rules) a=max(a,stroke(p.x-389.6,.35)*.62);
  if(p.x>510.5 && p.x<624.) a=max(a,stroke(p.y-326.5,.4)*note*.64);

  vec2 q=p-vec2(32.,279.95);
  float strip=box(q,vec2(16.35,73.35));
  if(strip<.65) {
    float dist=abs(q.x)>15.7 ? (q.x>0. ? 73.35+q.y : 253.-q.y)
                            : (q.y>0. ? 163.-q.x : 343.+q.x);
    float rim=stroke(strip,.56)*step(dist,359.5*outline);
    float crossbar=stroke(p.y-247.65,.49)*step(1.-tag,(p.x-15.)/34.);
    float band=step(305.75,p.y)*step(1.-tag,(p.y-305.75)/48.);
    float paint=max(rim,max(crossbar,band));
    c=mix(vec3(.975),ink,paint);
    a=max(paint,step(p.y,206.5+147.*tag)*step(strip,0.));
  }

  vec2 v=p-vec2(525.25+photoOffset,213.3);
  float photo=box(v,vec2(91.,63.))-4.;
  if(photo<=.8 && picture>0.) {
    vec2 uv=startUv+(v/vec2(190.,134.)+.5)*deltaUv;
    float cover=1.-smoothstep(-.55,.55,photo);
    if(loaded){
      vec4 tex=texture2D(image,vec2(uv.x,1.-uv.y));
      c=vec3(dot(tex.rgb,vec3(.213,.715,.072)));
      a=picture*tex.a*cover;
    }else{
      // 空槽只铺中性灰纸，保留标题页的明暗层次，不请求任何图片。
      vec2 d=(v-vec2(-19.,11.))/vec2(71.,58.);
      float shade=.39+.15*smoothstep(-30.,92.,v.x)-.16*exp(-dot(d,d))-.05*v.y/67.;
      c=vec3(shade);
      a=matAlpha*cover;
    }
    float k=1.-button;
    float tab=box(v-vec2(50.5+12.*k,54.7),vec2(41.,9.))-3.5;
    if(tab<=.5 && button>0.) {
      c=mix(vec3(1.,.68,.11),vec3(.99,.412,.064),clamp((p.y-255.5)/25.,0.,1.));
      a=button*(1.-smoothstep(-.5,.5,max(photo,tab)));
    }
  }
  gl_FragColor=vec4(c,a);
}`;
