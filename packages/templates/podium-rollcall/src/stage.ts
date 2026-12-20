import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 舞台用显示色拟合。云的底、侧面和高光层分别跟随镜头移动。
export const backdrop = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float cameraFrame, light;
uniform vec3 tone;
float slab(vec2 p,vec2 center,vec2 radius) {
  vec2 q=abs(p-center)-radius;
  return 1.-smoothstep(-.65,.65,max(q.x,q.y));
}
float star(vec2 p,float r,float a) {
  vec2 q=abs(mat2(cos(a),sin(a),-sin(a),cos(a))*p);
  q=vec2(max(q.x,q.y),min(q.x,q.y));
  vec2 v=vec2(-.62,.38)*r;
  q.x-=r;
  float d=length(q-v*clamp(dot(q,v)/dot(v,v),0.,1.));
  return .69*(1.-smoothstep(.06,.78,d))+.22*exp(-d*.47);
}
vec3 lamp(float d){
  vec3 c=mix(vec3(244.,219.,57.),vec3(230.,179.,49.),smoothstep(58.,158.,d));
  c=mix(c,vec3(189.,125.,37.),smoothstep(139.,186.,d));
  c=mix(c,vec3(102.,61.,30.),smoothstep(178.,220.,d));
  c=mix(c,vec3(39.,29.,25.),smoothstep(209.,255.,d));
  return mix(c,vec3(24.),smoothstep(248.,291.,d));
}
void main(){
  vec2 p=(screen-.5)*size+vec2(320.,180.);
  float t=cameraFrame;
  float travel=1.-exp(-t*.069);
  float late=1.-exp(-t*.018);
  float radius=length((p-vec2(317.,174.))/vec2(.65+.35*travel,.87+.09*travel));
  vec3 color=lamp(radius);
  float n=fbm((p+vec2(t*.31,0.))*.06,24u)-.5;
  color+=n*10.*(1.-smoothstep(180.,268.,radius));
  vec2 q=p;
  q.y-=24.*late;
  float side=slab(vec2(q.x+.42*p.y,q.y),vec2(389.,24.),vec2(10.,90.));
  float edge=slab(vec2(q.x+.42*p.y,q.y),vec2(385.,27.),vec2(6.,90.));
  float ceiling=slab(vec2(q.x+.42*p.y,q.y),vec2(423.,39.),vec2(36.,40.));
  ceiling*=1.-smoothstep(-1.,1.,p.x+.92*p.y-(548.-74.*late));
  float lower=slab(p,vec2(393.-13.*late,98.+21.*late),vec2(45.,4.));
  float near=slab(vec2(q.x+.94*q.y,q.y),vec2(476.+31.*(1.-late),31.),vec2(32.,10.));
  float right=slab(p,vec2(551.-99.*late,76.+19.*late),vec2(27.,6.5));
  float bevel=slab(p,vec2(526.-99.*late,83.+19.*late),vec2(12.,6.));
  float ledge=slab(p,vec2(339.,31.+21.*travel),vec2(37.-12.*late,11.));
  float underside=slab(p,vec2(339.,54.+21.*travel),vec2(37.-12.*late,12.));
  float left=slab(vec2(p.x-1.29*p.y,p.y),vec2(44.-11.*late,62.+24.*late),vec2(56.,10.));
  float leftSide=slab(p,vec2(58.+127.*late,97.+21.*late),vec2(22.,5.5));
  float fade=1.-smoothstep(163.,293.,abs(p.x-320.));
  float cloud=max(max(ceiling,side),max(near,max(underside,lower)));
  cloud=max(cloud,max(left,max(leftSide,max(right,bevel))));
  vec3 gold=mix(vec3(251.,255.,85.),vec3(247.,239.,69.),smoothstep(375.,467.,p.x));
  color=mix(color,gold,clamp(cloud*fade,0.,1.));
  color=mix(color,vec3(255.,255.,190.),max(edge,.85*max(near,leftSide))*fade);
  color=mix(color,vec3(255.,255.,245.),ledge);
  float pool=length((p-vec2(512.,95.))/vec2(69.,25.));
  color=mix(color,vec3(76.,32.,20.),.74*smoothstep(26.,60.,t)*(1.-smoothstep(.48,1.31,pool+n*.62)));
  float turn=t*.021;
  float stars=star(p-vec2(122.+12.*travel,42.+5.*travel),clamp(7.*t,.01,36.),.38+turn);
  stars+=smoothstep(14.,29.,t)*star(p-vec2(308.,46.),16.,.6-turn);
  stars+=smoothstep(31.,50.,t)*star(p-vec2(490.,40.),32.,.99-turn);
  stars+=smoothstep(11.,22.,t)*star(p-vec2(187.+77.*late,103.),33.,.1+turn);
  vec3 base=vec3(25.,23.,26.);
  // 腿间能看到的是舞台下方的深色雾，光源止于名册之上。
  float foot=1.-.99*smoothstep(208.,335.,p.y);
  color=mix(base,color,foot);
  color=base+(color-base)*tone*light;
  color+=vec3(186.,196.,169.)*stars*light;
  vec3 srgb=clamp(color/255.,0.,1.);
  gl_FragColor=vec4(pow((srgb+.055)/1.055,vec3(2.4)),1.);
}`;

export const shadow = /* glsl */ `
varying vec2 screen;
uniform vec2 size;
uniform float alpha;
void main(){
  float y=(screen.y-.5)*size.y+180.;
  gl_FragColor=vec4(vec3(.0097,.0082,.0103),max(alpha,smoothstep(230.,328.,y)));
}`;

export const panel = /* glsl */ `
varying vec2 screen;
uniform vec2 bounds;
uniform float reveal, border;
void main(){
  vec2 pt=(screen-.5)*bounds;
  vec2 q=abs(pt)-bounds*.5+7.;
  float d=length(max(q,vec2(0.)))+min(max(q.x,q.y),0.)-6.5;
  if(d>.9)discard;
  float shine=.4+.6*pow(abs(sin(pt.x*.036+pt.y*.058+reveal)),2.);
  float edge=smoothstep(-1.1,-.19,d)*shine;
  float split=(1.-smoothstep(.12,.85,abs(pt.y+17.)))*(1.-smoothstep(11.,33.,abs(pt.x)))*border;
  float trail=smoothstep(.0,.23,reveal*1.23-abs(atan(pt.y,pt.x))*.318);
  float stroke=max(split,edge*trail);
  gl_FragColor=vec4(mix(vec3(.006),vec3(.81),stroke),(.71+.27*stroke)*smoothstep(0.,.58,reveal)*(1.-smoothstep(.02,.85,d)));
}`;

export const divider = /* glsl */ `varying vec2 screen;
void main(){gl_FragColor=vec4(vec3(1.),.95*smoothstep(0.,.25,min(screen.y,1.-screen.y)));}`;

export const flash = /* glsl */ `
varying vec2 screen;
uniform float alpha;
uniform vec3 ink;
void main(){
  vec2 p=(screen-.5)*vec2(2.,1.5);
  gl_FragColor=vec4(ink,alpha*exp(-dot(p,p)*3.));
}`;

// 以模型深度找轮廓，逆光只洇到边缘。烟雾通过整幅预乘结果的透明度卷走字幕和舞台。
export const finish = /* glsl */ `
${GLSL_NOISE}
uniform vec2 size;
uniform float frame, opacity, radius, smoke, light, mistAge;
float bell(float x){return exp(-x*x);}
float mist(vec2 p) {
  float x=p.x, y=p.y;
  // 三股烟从两个不同高度的底部缺口和右侧进入，中央偏右留一窄条暗部。
  float left=216.8-.083*y+.000014*pow(abs(x-64.),2.);
  left+=3.9*bell((x-154.)/38.)-2.3*bell((x-90.)/52.);
  float middle=216.-.079*y+max(x-302.,0.)*.065;
  float bottom=mix(left,middle,smoothstep(156.,241.,x));
  bottom+=.055*max(x-336.,0.);
  float flank=187.6+(634.-x)*.063+6.3*bell(y/65.)+8.*bell((y-321.)/74.)*smoothstep(90.,220.,634.-x);
  float arrival=min(bottom,flank);
  float age=mistAge;
  float curl=fbm(p*.035+vec2(-frame*.22,frame*.34),45u)-.5;
  float fine=fbm(p*.094+vec2(-frame*.12,frame*.21),71u)-.5;
  float d=arrival-age+curl*5.6+fine*1.56;
  float dark=smoothstep(-1.95,1.4,d);
  float wisp=.17+.18*curl+.19*fine;
  wisp*=1.-smoothstep(2.,14.,-d);
  wisp+=.21*bell((y-11.)/61.)*bell((x-420.)/216.);
  wisp+=.15*bell(x/111.)*smoothstep(22.,172.,y);
  wisp+=.1*bell((x-591.)/78.)+.08*bell((x-439.)/69.)*smoothstep(195.,306.,y);
  return mix(max(0.,wisp),1.,dark)*(1.-smoothstep(216.,226.,frame));
}
vec4 post(vec2 uv){
  vec4 c=texture(sceneColor,uv);
  vec2 p=(uv-.5)*vec2(1.,-1.)*size+vec2(320.,180.);
  float a=opacity;
  if(frame<13.){
    float d=length((p-vec2(308.,14.))*vec2(.94,1.));
    a*=1.-smoothstep(radius-59.,radius+61.,d);
  }
  if(smoke>0.)a*=mix(1.,mist(p),smoothstep(0.,.065,smoke));
  if(a<=0.)return vec4(0.);
  if(p.y<241.&&light>.0){
    vec2 dx=vec2(1./size.x,0.),dy=vec2(0.,1./size.y);
    // 在玩家轮廓内沿取相邻灯色，避开两个角标，防止字边复制到空白处。
    float actor=1.-step(.99999,texture(sceneDepth,uv).x);
    float field=smoothstep(0.,15.,min(p.x-102.,517.-p.x));
    if(actor>.5 || field>0.){
      vec3 sum=vec3(0.);
      for(int i=0;i<8;i++){
        float angle=float(i)*.785398;
        vec2 v=dx*cos(angle)+dy*sin(angle);
        sum+=texture(sceneColor,uv+v*2.4).rgb*.64+texture(sceneColor,uv+v*5.).rgb*.36;
      }
      vec3 blur=sum*.125;
      float hot=smoothstep(.24,.95,blur.g);
      float rim=max(0.,blur.g-c.g)*actor;
      c.rgb+=vec3(.83,.7,.07)*rim*light;
      c.rgb+=vec3(.48,.4,.045)*hot*field*light*(1.-actor);
    }
  }
  return c*a;
}`;
