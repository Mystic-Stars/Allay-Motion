import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 三团烟依次从底部、左边和右边扩散，进退两次的中心和延迟不同。
export const mask = `${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float enter, leave;
uniform vec3 base;
void main(){
  vec2 p=(screen-.5)*size+vec2(320.,180.);
  vec2 shift=vec2(fbm(p*.023,13u),fbm(p*.032,77u))-.5;
  vec2 q=p+shift*63.;
  float a=min(length(q-vec2(375.,350.)),min(length(q-vec2(-10.,192.))+37.,length(q-vec2(670.,88.))+107.));
  float b=min(length(q-vec2(370.,375.)),min(length(q-vec2(-38.,169.))+85.,length(q-vec2(710.,87.))+123.));
  if(all(greaterThanEqual(p,vec2(0.)))&&all(lessThanEqual(p,vec2(640.,360.)))&&a<enter&&b>leave)discard;
  gl_FragColor=vec4(base,1.);
  #include <colorspace_fragment>
}`;

// 背景和前景共用同一束光和同一组噪声。前景只盖住超出卡片的肩膀、脚和栏间空隙。
export const roster = `${GLSL_NOISE}
varying vec2 screen;
uniform float pitch, count, front, frame;
uniform vec3 glow;
void main(){
  vec2 p=screen*vec2(640.,360.);
  vec2 mid=p-vec2(320.,185.);
  float x=mod(mid.x+.5*pitch*count,pitch)-.5*pitch;
  float dist=max(abs(x)-.5*pitch+5.,abs(mid.y)-112.5);
  bool column=abs(mid.x)<.5*pitch*count;
  float haze=fbm(p*.013+vec2(-frame*.00084,frame*.00037),31u);
  float beam=exp(-abs(mid.x)/(67.+p.y*.35))*exp(-p.y/277.);
  float smoke=pow(haze,2.)*smoothstep(80.,318.,p.y);
  vec2 ring=(p-vec2(320.,172.))*vec2(1.,.93);
  float r=length(ring);
  float arc=abs(r-114.)-4.;
  float emblem=exp(-abs(arc)*.5)+.55*exp(-abs(r-128.)*.6);
  float rays=abs(abs(ring.x)-abs(ring.y)*.74);
  emblem+=step(r,129.)*exp(-rays*.19);
  float light=.69*beam*(.52+haze)+.21*smoke+.062*smoothstep(200.,342.,p.y);
  vec3 c=vec3(.0047,.0039,.0046)+glow*(light+emblem*.04);
  c+=vec3(.58,.54,.49)*exp(-length((p-vec2(320.,18.))*vec2(.58,1.))*.041);
  float alpha=1.;
  if(column){
    c*=1.-.16*(1.-smoothstep(-1.,1.,dist));
    if(front>.5){
      float edge=1.-smoothstep(.05,1.05,abs(dist));
      float jewel=abs(abs(x)-8.)+abs(p.y-72.5);
      float diamonds=min(jewel-2.35,abs(x)+abs(p.y-72.5)-3.4);
      float spark=1.-smoothstep(-.6,.6,diamonds);
      c=mix(c,vec3(.91,.86,.79),.48*edge)+vec3(.26,.20,.15)*exp(-max(0.,diamonds)*.32);
      c=mix(c,vec3(1.),spark);
      alpha=max(max(edge,spark),max(step(0.,dist),.88*smoothstep(204.,281.,p.y)));
    }
  }
  gl_FragColor=vec4(c,alpha);
  #include <colorspace_fragment>
}`;

export const waiting = `varying vec2 screen;
uniform float fade, angle;
void main(){
  vec2 p=(screen-.5)*50.;
  vec2 q=abs(mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p);
  float d=min(abs(length(p)-16.),abs(max(q.x,q.y)-14.));
  float crosshair=max(min(abs(p.x),abs(p.y))-.73,max(abs(p.x),abs(p.y))-3.5);
  float intensity=max(1.-smoothstep(-.3,.5,crosshair),.8*exp(-d*1.6));
  gl_FragColor=vec4(1.,.36,.054,(intensity+.1*exp(-length(p)*.11))*fade);
  #include <colorspace_fragment>
}`;
