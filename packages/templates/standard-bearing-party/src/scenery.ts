import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 深度板在全空处挡住所有层，最后一遍只对烟沿做软裁切。两遍共用轮廓与时钟。
const smokeMask = `${GLSL_NOISE}
uniform vec2 size;
uniform float enter, leave, closing;
uniform vec4 plume;
float cloud(vec2 delta, vec2 axes, float turbulence) {
  if(min(axes.x,axes.y)<.01) return 0.;
  float d=(1.-length(delta/axes))*min(axes.x,axes.y);
  return smoothstep(-7.,7.,d+turbulence);
}
float coverage(vec2 screen){
  vec2 p=(screen-.5)*size+vec2(320.,180.);
  float radius=closing>.5 ? leave : enter;
  float a=0.;
  if(all(greaterThanEqual(p,vec2(0.)))&&all(lessThanEqual(p,vec2(640.,360.)))){
    float w=max(0.,radius)+11.*(1.-smoothstep(122.,150.,radius));
    float noise=(fbm(p*.036,13u)-.5)*38.+(fbm(p*.12,77u)-.5)*11.;
    vec2 q=p-vec2(380.,360.);
    q.x+=.028*q.y;
    float notch=16.*exp(-abs(q.x+7.)*.11);
    float lower=cloud(q,vec2(w,plume.x),noise-notch);
    float l=plume.y;
    float r=plume.z;
    float side=cloud(p-vec2(0.,201.-30.*(1.-smoothstep(16.,31.,l))),
      vec2(l,min(1.8*l+15.,.79*l+42.)),noise);
    float far=cloud(p-vec2(654.,97.),vec2(r+14.,min(r*2.5,r*.63+61.)),noise);
    float smoke=max(lower,max(side,far));
    a=closing>.5 ? (1.-smoke)*plume.w : max(smoke,plume.w);
  }
  return a;
}`;

export const mask = `${smokeMask}
varying vec2 screen;
uniform float feather;
uniform vec3 base;
void main(){
  float a=coverage(screen);
  if(feather<.5){
    if(a>0.)discard;
    gl_FragColor=vec4(base,1.);
  }else{
    if(a<=0.||a>=1.)discard;
    gl_FragColor=vec4(base,1.-a);
  }
  #include <colorspace_fragment>
}`;

// 后处理的 UV 从左下起算，烟幕坐标从左上起算。预乘色与 alpha 同乘保留比例。
export const featherPost = `${smokeMask}
vec4 post(vec2 uv){
  float a=coverage(vec2(uv.x,1.-uv.y));
  return texture(sceneColor,uv)*a;
}`;

// 暖光使用设计空间中的亮度包络。雾层盖住下身，头盔的蓝色反光随每位玩家一起升起。
export const roster = `${GLSL_NOISE}
varying vec2 screen;
uniform float pitch, count, front, frame, armor;
uniform float helmets[6];
uniform vec3 glow;
void main(){
  vec2 p=screen*vec2(640.,360.);
  vec2 mid=p-vec2(320.,185.);
  float x=mod(mid.x+.5*pitch*count,pitch)-.5*pitch;
  float dist=max(abs(x)-.5*pitch+5.,abs(mid.y)-112.5);
  bool column=abs(mid.x)<.5*pitch*count;
  float haze=fbm(p*.021+vec2(-frame*.00084,frame*.00037),31u);
  vec2 ring=(p-vec2(320.,172.))*vec2(1.,.93);
  float r=length(ring);
  float arc=abs(r-114.)-4.;
  float emblem=exp(-abs(arc)*.5)+.55*exp(-abs(r-128.)*.6);
  emblem+=step(r,129.)*exp(-abs(abs(ring.x)-abs(ring.y)*.74)*.19);
  float offset=abs(mid.x-13.);
  float spread=79.+p.y*.56;
  float beam=exp(-pow(offset/spread,2.35))*(1.-smoothstep(22.,310.,p.y));
  float warmth=smoothstep(115.,318.,p.y)*(1.-smoothstep(191.,352.,abs(mid.x)));
  float rim=exp(-((p.y-357.)/34.)*((p.y-357.)/34.));
  float hotSpot=exp(-length((p-vec2(340.,17.))*vec2(.43,1.))*.044);
  float fog=(.75+.47*haze);
  vec3 illumination=beam*vec3(142.,73.,56.)*fog+warmth*vec3(82.,49.,30.)*(.79+.42*haze);
  illumination+=warmth*rim*vec3(13.,3.,2.)*haze;
  illumination+=hotSpot*vec3(26.,55.,65.)+emblem*vec3(13.,9.,8.);
  vec3 srgb=(vec3(16.,11.,15.)+illumination)/255.;
  vec3 c=pow((srgb+.055)/1.055,vec3(2.4))*glow/vec3(.839,.279,.125);
  float alpha=1.;
  if(column){
    float inside=1.-smoothstep(-1.,1.,dist);
    c*=1.-.18*inside;
    if(front>.5){
      float edge=1.-smoothstep(.02,.88,abs(dist));
      float jewel=abs(abs(x)-8.)+abs(p.y-72.5);
      float diamonds=min(jewel-2.35,abs(x)+abs(p.y-72.5)-3.4);
      float spark=1.-smoothstep(-.6,.6,diamonds);
      int i=int(clamp(floor(mid.x/pitch+.5*count),0.,5.));
      float h=p.y-helmets[i];
      float visor=armor*smoothstep(-1.,3.,h)*(1.-smoothstep(25.,55.,h))
        *(1.-smoothstep(.27,.34,abs(x)/pitch));
      float smoke=.94*smoothstep(214.,283.,p.y);
      c=mix(c,vec3(.003,.006,.014),visor*(1.-smoke));
      c=mix(c,vec3(.91,.86,.79),.28*edge)+vec3(.16,.125,.10)*exp(-max(0.,diamonds)*.52);
      c=mix(c,vec3(1.),spark);
      alpha=max(max(edge,spark),max(step(0.,dist),max(smoke,.56*visor)));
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
