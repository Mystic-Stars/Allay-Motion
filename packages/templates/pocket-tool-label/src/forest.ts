import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 由入场时的 17 列交点拟合弧高，前景深度遮罩与林地使用同一边界。
export const curtain = `
uniform float top,hole,arc;
vec2 distances(vec2 uv){
  vec2 p=uv*vec2(640.,360.);
  float x=(p.x-317.5)/320.;
  float u=x*x;
  float inner=mix(.83,.717,smoothstep(75.,111.,arc));
  float rim=arc*u*(inner+u*(.1+u*(.9-inner)));
  float circle=length(p-vec2(323.5,169.5));
  return vec2(p.y-top-rim,hole>0.?circle-hole:10.);
}`;

// 林地分成树冠、枝干、林窗、远方台阶与近景草坡。以 640 × 360 的布景坐标布局。
export const forest = `
${GLSL_NOISE}
${curtain}
varying vec2 vPos,vUv;
uniform float fit,gold,tagY;
uniform vec2 zoom,focus;
uniform vec3 sky,tagColor;
float blockAt(vec2 p,vec2 centre,vec2 bounds,float soft){
  vec2 s=abs(p-centre)-bounds;
  return 1.-smoothstep(-soft,soft,max(s.x,s.y));
}
float crown(vec2 p,vec2 center,vec2 halfSize,float clutter){
  vec2 a=abs(p-center)/halfSize;
  float edge=max(a.x,a.y)+.28*min(a.x,a.y)+clutter;
  return 1.-smoothstep(.81,1.24,edge);
}
float gaussian(vec2 p,vec2 center,vec2 radius){
  vec2 d=(p-center)/radius;
  return exp(-dot(d,d));
}
float linearChannel(float c){
  return c<.04045?c/12.92:pow((c+.055)/1.055,2.4);
}
// 林窗按透光强度分开着色，亮部和林地的色温不同。
vec3 windowLight(vec2 p,vec3 shade,vec3 tint){
  float y=p.y;
  float left=249.-13.*smoothstep(74.,87.,y)-11.*smoothstep(85.,95.,y)
    -22.*smoothstep(92.,103.,y)+10.*smoothstep(121.,135.,y)
    +4.*smoothstep(139.,150.,y)+10.*smoothstep(151.,166.,y);
  float right=282.-7.*smoothstep(122.,137.,y)-26.*smoothstep(129.,155.,y);
  float glow=smoothstep(left-14.,left+12.,p.x)*(1.-smoothstep(right-18.,right+14.,p.x));
  glow*=smoothstep(42.,95.,y)*(1.-smoothstep(142.,182.,y));
  float center=smoothstep(left-7.,left+10.,p.x)*(1.-smoothstep(right-16.,right+8.,p.x));
  center*=smoothstep(54.,104.,y)*(1.-smoothstep(144.,170.,y));
  float light=max(center,.71*glow);
  vec3 color=tint*vec3(1.02,1.21,1.07);
  color*=vec3(.94+.08*smoothstep(89.,137.,y),.92+.09*smoothstep(101.,121.,y)-.21*smoothstep(130.,164.,y),.95+.08*smoothstep(90.,130.,y));
  shade=mix(shade,color,light);
  // 右窗由三段错开的枝干围出。透光最强的区域在第二段上方。
  left=446.-12.*smoothstep(225.,234.,y)-10.*smoothstep(253.,266.,y);
  right=481.+2.1*smoothstep(238.,250.,y)-4.6*smoothstep(253.,280.,y);
  float head=204.4+.011*pow(abs(p.x-467.),2.);
  float width=smoothstep(left-7.,left+5.,p.x)*(1.-smoothstep(right-6.,right+6.,p.x));
  float open=width*smoothstep(head-6.,head+6.,y)*(1.-smoothstep(272.,293.,y));
  float core=gaussian(p,vec2(455.,243.),vec2(31.,14.));
  float foot=smoothstep(248.,273.,y);
  vec3 pane=tint*(vec3(.87,.69,.89)+vec3(.082,.37,.117)*core-vec3(.16,.18,.17)*foot);
  shade=mix(shade,pane,open);
  float notch=blockAt(p,vec2(438.5,225.),vec2(4.,6.),3.7);
  return mix(shade,tint*vec3(.57,.43,.6),notch*.91);
}
void main(){
  vec2 stage=vPos/fit*vec2(1.,-1.)+vec2(320.,180.);
  vec2 p=(stage-focus)/zoom+focus;
  float grain=fbm(p*.093,22u);
  float leaves=.52*fbm(p*.044,273u)+.48*grain;
  float cut=.6*(leaves-.5);
  vec2 q=p+vec2(4.*(grain-.5),3.*(leaves-.5));
  float vignette=1.-smoothstep(.26,.72,length(vUv-.5));
  float haze=fbm(p*.021,13u);
  float light=.103+.058*(haze-.5);
  float shafts=max(blockAt(q,vec2(239.,208.),vec2(50.,58.),13.),blockAt(q,vec2(238.,252.),vec2(24.,31.),9.));
  shafts*=1.-.64*blockAt(q,vec2(203.,266.),vec2(11.,12.),6.);
  shafts*=1.-.68*blockAt(q,vec2(263.,238.),vec2(16.,8.),9.);
  light+=shafts*(.15+.30*leaves);
  float trees=max(crown(q,vec2(174.,87.),vec2(34.,35.),cut),crown(q,vec2(185.,157.),vec2(18.,26.),cut));
  trees=max(trees,crown(q,vec2(231.,45.),vec2(42.,26.),cut));
  trees=max(trees,crown(q,vec2(378.,100.),vec2(38.,34.),cut));
  trees=max(trees,crown(q,vec2(317.,125.),vec2(40.,68.),cut));
  light+=trees*(.118+.39*leaves)*(.41+1.12*haze);
  light+=.095*gaussian(q,vec2(381.,98.),vec2(22.,33.));
  light-=.065*gaussian(q,vec2(238.,221.),vec2(22.,35.));
  light+=.20*blockAt(q,vec2(138.,110.),vec2(43.,27.),11.)*leaves;
  light+=.22*crown(q,vec2(69.,232.),vec2(14.,29.),cut)*leaves;
  light+=.51*crown(q,vec2(13.,273.),vec2(33.,27.),cut)*(.61+leaves);
  light+=.32*gaussian(q,vec2(143.,268.),vec2(7.,5.));
  light+=.29*gaussian(q,vec2(522.,140.),vec2(9.,10.));
  light+=.11*crown(q,vec2(587.,56.),vec2(37.,44.),cut)*leaves;
  float bark=blockAt(q,vec2(397.,211.),vec2(22.,70.),8.);
  bark=max(bark,blockAt(q,vec2(492.,215.),vec2(17.,69.),7.));
  light=mix(light,.115+.046*grain,bark);
  float terraces=blockAt(q,vec2(550.,182.),vec2(22.,14.),7.);
  light+=terraces*(.4*grain+.17*haze);
  light+=max(blockAt(q,vec2(555.,225.),vec2(24.,20.),7.),blockAt(q,vec2(610.,222.),vec2(19.,27.),11.))*(.25*grain+.10*haze);
  light+=.12*blockAt(q,vec2(578.,282.),vec2(47.,13.),9.);
  light*=.48+.52*smoothstep(-35.,96.,p.y);
  light+=.17*gaussian(q,vec2(304.,40.),vec2(127.,24.))*(.45+haze);
  light+=.22*gaussian(q,vec2(253.,184.),vec2(26.,35.))*leaves;
  light+=.14*gaussian(q,vec2(229.,82.),vec2(44.,26.));
  light+=.16*gaussian(q,vec2(301.,112.),vec2(19.,18.));
  light+=.19*gaussian(q,vec2(273.,10.),vec2(7.,9.));
  // 草坡左窄右宽，右侧远景在草面与台阶之间保留一道暗沟。
  float turf=fbm(p*vec2(.092,.062),39u);
  float hill=smoothstep(174.,420.,p.x);
  float ground=p.y-296.-.074*(p.x-320.)+4.*(turf-.5);
  float spread=6.+10.*hill-5.*smoothstep(430.,576.,p.x);
  float crest=smoothstep(-spread-8.,-spread+5.,ground)*(1.-smoothstep(spread-4.,spread+8.,ground));
  crest*=smoothstep(99.,214.,p.x)*(1.-.69*smoothstep(405.,618.,p.x));
  light=mix(light,.155+.093*turf,smoothstep(-spread-10.,spread+4.,ground));
  light=mix(light,.525+.064*turf,crest);
  light*=.27+.73*vignette;
  light*=1.-.46*smoothstep(305.,389.,p.y);
  light+=.096*gaussian(p,vec2(485.,326.),vec2(174.,40.));
  light+=.055*gaussian(p,vec2(625.,294.),vec2(73.,27.));
  light*=1.-.47*(1.-smoothstep(.9,1.07,length((p-vec2(306.,333.))/vec2(73.,13.))));
  light+=.04*fbm(p*.046,142u)*smoothstep(92.,230.,p.y);
  vec3 tint=sqrt(sky);
  vec3 color=windowLight(q,tint*vec3(1.,.674,.99)*light,tint);
  color*=smoothstep(.0,.15,vignette)*.8+.2;
  vec2 tagDist=max(abs(stage-vec2(319.5,tagY+8.8))-vec2(40.5,8.5),vec2(0.));
  float glint=gold*exp(-length(tagDist)/10.5);
  color+=sqrt(tagColor)*vec3(.218,.18,.0)*glint;
  color.b*=1.-.45*glint;
  vec2 edge=distances(vec2(vUv.x,1.-vUv.y));
  float opacity=smoothstep(-3.,3.,edge.x)*smoothstep(-8.,8.,edge.y);
  gl_FragColor=vec4(linearChannel(color.r),linearChannel(color.g),linearChannel(color.b),opacity);
  #include <colorspace_fragment>
}`;
