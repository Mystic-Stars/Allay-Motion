import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 林缘的低频明暗、树梢和地面反光各自移动。以 sRGB 色阶拟合，再交给线性帧管线。
const shared = /* glsl */ `
varying vec2 screen;
uniform vec2 extent;
uniform float frame;
uniform vec3 accent;
vec3 linearInk(vec3 c) {
  vec3 rgb=clamp(c/255.,0.,1.);
  return mix(rgb/12.92,pow((rgb+.055)/1.055,vec3(2.4)),step(vec3(.04045),rgb));
}
float lamp(vec2 p, vec2 radius) {
  vec2 d=p/radius;
  return exp(-dot(d,d));
}
float boxDist(vec2 p, vec2 radius) {
  vec2 d=abs(p)-radius;
  return max(d.x,d.y);
}
float ink(float d, float radius) {
  return 1.-smoothstep(radius-.46,radius+.46,abs(d));
}
`;

export const forest = /* glsl */ `
${shared}
${GLSL_NOISE}
uniform bool solid;
void main() {
  vec2 p=(screen-.5)*extent+vec2(320.,180.);
  float x=p.x;
  float y=p.y;
  float smoke=fbm(p*vec2(.018,.027)+vec2(frame*.0012,0.),17u);
  float bark=fbm(p*vec2(.038,.011),5u);
  float haze=lamp(p-vec2(257.,92.),vec2(173.,70.));
  float edge=lamp(p-vec2(311.,44.),vec2(142.,78.));
  float depth=lamp(p-vec2(314.,254.),vec2(234.,25.));
  float ridge=169.-104.*smoothstep(384.,536.,x)
     -60.*lamp(vec2(x-57.,0.),vec2(101.,1.)) + (bark-.54)*113.;
  float canopy=smoothstep(ridge-9.,ridge+9.,y);
  float trunk=lamp(vec2(x-65.,0.),vec2(19.,1.))+
    lamp(vec2(x-461.,0.),vec2(15.,1.)) + lamp(vec2(x-536.,0.),vec2(25.,1.));
  float sun=(.72*haze+.23*edge)*max(.04,1.-canopy-.78*trunk);
  float sweep=1.-smoothstep(19.,43.,frame)+smoothstep(123.,155.,frame);
  float side=lamp(p-vec2(24.,102.),vec2(128.,99.))*sweep;
  float spike=lamp(p-vec2(348.,-22.),vec2(236.,95.))*smoothstep(145.,170.,frame);
  float hill=smoothstep(213.,324.,y)*(.48+.47*smoke);
  float glow=.008+sun+side*.64+spike*.79+.35*depth + .15*hill;
  glow+=.15*lamp(p-vec2(29.,114.),vec2(48.,64.));
  glow*=clamp(.64+.73*smoke+.09*sin(y*.063),.42,1.31);
  glow+=.32*lamp(p-vec2(172.,114.),vec2(85.,74.));
  glow+=.21*lamp(p-vec2(155.,362.),vec2(153.,45.));
  vec3 c=vec3(10.,11.,10.)+vec3(32.,198.,16.)*glow;
  c+=vec3(5.,26.,4.)*(smoke-.43);
  c+=vec3(9.,-12.,8.)*haze;
  c+=vec3(14.,7.,13.)*hill;
  c+=vec3(11.,74.,6.)*exp(-abs(boxDist(p-vec2(448.,182.),vec2(146.,120.)))*.09);
  c+=vec3(7.,36.,1.)*lamp(p-vec2(223.,280.),vec2(150.,51.));
  c+=3.*(vnoise(p*.41,31u)-.5);
  vec3 light=max(vec3(0.),linearInk(c)+(accent-vec3(.02956,1.,.01764))*glow*.24);
  gl_FragColor=vec4(light,1.);
}
`;

// 白框从底边两端生长。上下排和物品用三条独立的轨迹，角签与上排格共用中心。
export const kit = /* glsl */ `
${shared}
uniform vec4 topSize, bottomSize;
uniform float border;
void main() {
  vec2 p=(screen-.5)*extent+vec2(320.,180.);
  vec2 q=p-vec2(448.,182.25);
  float d=boxDist(q,vec2(145.95,120.5));
  vec3 c=vec3(8,11,9);
  float a=(1.-smoothstep(-.5,.5,d))*.63*smoothstep(8.,23.,frame);
  float line=ink(d,.64);
  float lengthAlong = abs(q.y)>119.5 ? (q.y>0. ? abs(q.x) : 533.-abs(q.x)) : 266.-q.y;
  line*=1.-smoothstep(border-2.,border+2.,lengthAlong);
  float outer=exp(-abs(d)*.24)*.43*smoothstep(8.,23.,frame);
  c=mix(c,vec3(81,255,35),outer);
  c=mix(c,vec3(236,255,225),line);
  a=max(a,max(outer,line));
  for(int i=0;i<4;i++) {
    float x=350.+65.66*float(i);
    if(topSize[i]>.003) {
      vec2 t=(p-vec2(x,176.36))/topSize[i];
      float box=boxDist(t,vec2(30.1));
      if (box<.25) {
        float shine=.1+.07*clamp(1.-length(t)/36.,0.,1.);
        c=vec3(21.,118.,15.)+vec3(20.,151.,11.)*shine;
        float blade=step(40.,t.x+t.y);
        c=mix(c,vec3(53.,255.,34.),max(ink(box+.96,1.04),blade));
        a=.97;
      }
    }
    if(bottomSize[i]>.003) {
      vec2 t=(p-vec2(x,242.7))/bottomSize[i];
      float box=boxDist(t,vec2(29.8));
      if(box<.25) {
        float green=lamp(p-vec2(410.,280.),vec2(118.,39.));
        c=vec3(72.,94.,63.)+vec3(32.,118.,15.)*green;
        c=mix(c,vec3(204.,237.,188.),ink(box+.55,.57));
        float crosshair=min(boxDist(t,vec2(1.85,9.5)),boxDist(t,vec2(9.5,1.85)));
        c=mix(c,vec3(179.,207.,165.),1.-smoothstep(-.42,.42,crosshair));
        a=.95;
      }
    }
  }
  vec2 arrow=vec2(abs(q.x)-121.7,p.y-286.8);
  if(abs(arrow.x)<3.4 && abs(arrow.y)<(3.5-arrow.x)*.59) {
    c=vec3(243.,253.,236.);
    a=smoothstep(7.,21.,frame);
  }
  vec3 paint=linearInk(c);
  float hue=clamp((c.g-c.r-50.)/125.,0.,1.);
  gl_FragColor=vec4(max(vec3(0.),paint+(accent-vec3(.02956,1.,.01764))*hue),a);
}
`;

export const veil = /* glsl */ `
uniform vec2 extent;
uniform float reach, frame;
uniform bool leaving, solid;
${GLSL_NOISE}
vec4 post(vec2 uv) {
  vec2 p=(vec2(uv.x,1.-uv.y)-.5)*extent+vec2(320.,180.);
  float fog=(fbm(p*.019,26u)-.5)*100.+(vnoise(p*.15,12u)-.5)*13.;
  float dist=length((p-vec2(344.,375.))*vec2(.91,.84));
  if(leaving) {
    dist=min(length((p-vec2(638.,126.))*vec2(.86,.91)),length((p-vec2(162.,409.))*vec2(.81,.95)));
  }
  if(leaving && extent.x>extent.y) {
    // 退场右缘从面板中部开始，下沿先穿过人物与面板之间的空隙。
    float east=length((p-vec2(622.,179.))*vec2(.88,1.07));
    float base=length((p-vec2(213.,386.))*vec2(1.05,.94));
    dist=min(east,base);
  }
  float mask=smoothstep(reach-38.,reach+38.,dist+fog);
  if(leaving && extent.x>extent.y) {
    float haze=(1.-smoothstep(0.,58.,min(p.x,p.y)+fog*.36))*smoothstep(172.,177.,frame);
    mask=max(mask,.46*haze)*(1.-smoothstep(176.,179.,frame));
  }
  vec4 col=texture(sceneColor,uv)*(leaving ? mask : 1.-mask);
  return solid ? col+vec4(.003,.008,.003,1.)*(1.-col.a) : col;
}
`;
