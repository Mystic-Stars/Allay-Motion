const UV = /* glsl */ `
varying vec2 screen;
uniform float f,aspect,radius;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
export const ROOM = /* glsl */ `${UV}
uniform vec3 pose;
uniform float angle;
uniform vec2 viewport,exposure;
float hash(vec2 q){
  vec3 v=fract(q.xyx*vec3(.1031,.103,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float noise(vec2 p){
  vec2 q=floor(p),u=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(hash(q),hash(q+vec2(1.,0.)),u.x),mix(hash(q+vec2(0.,1.)),hash(q+1.),u.x),u.y);
}
float bell(vec2 d){return exp(-dot(d,d));}
// 旋转的折笔符号散在墙面，低频明暗不跟随展品。
float rune(vec2 p,vec2 center,float a,float kind){
  vec2 v=mat2(cos(a),-sin(a),sin(a),cos(a))*(p-center);
  vec2 l=abs(v-vec2(-12.,-1.))-vec2(4.6,24.);
  vec2 h=abs(v-vec2(2.,19.))-vec2(18.,4.6);
  vec2 d=abs(v-vec2(14.,-21.))-vec2(4.8);
  if(kind>.5){
    l=abs(v-vec2(-12.,-10.))-vec2(4.,14.);
    h=abs(v)-vec2(16.,4.);
    d=abs(v-vec2(12.,10.))-vec2(4.,14.);
  }
  return 1.-smoothstep(-4.5,5.5,min(min(max(l.x,l.y),max(h.x,h.y)),max(d.x,d.y)));
}
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  vec2 q=p-vec2(390.,0.);
  float rim=bell(q/vec2(253.,132.));
  float wash=bell((p-vec2(276.,-32.))/vec2(440.,145.));
  vec3 c=vec3(21.,19.,33.)+rim*vec3(61.,3.,86.)+wash*vec3(21.,-12.,24.);
  c+=vec3(5.,4.,7.)*bell((p-vec2(313.,246.))/vec2(93.,149.));
  c+=vec3(6.,1.,7.)*bell((p-vec2(280.,100.))/vec2(147.,147.));
  c-=vec3(14.,3.,18.)*bell((p-vec2(627.,9.))/vec2(142.,87.));
  float flash=bell((p-vec2(364.,14.))/vec2(298.,185.));
  c+=exposure.x*flash*vec3(38.,1.,43.)+exposure.y*vec3(10.,8.,19.);
  c+=vec3(6.,4.,10.)*(hash(floor((p+vec2(f*.11,0.))/16.))-.46);
  c+=vec3(9.,5.,11.)*(noise((p+vec2(f*.18,0.))/7.)-.5)*(.4+rim);
  float drift=(f-225.)*.32;
  vec2 wall=p-vec2(drift,4.*sin(f*.022));
  float signs=rune(wall,vec2(235.,60.),.10,0.)+rune(wall,vec2(398.,113.),-.46,1.)
    +rune(wall,vec2(67.,41.),-.34,0.)+rune(wall,vec2(173.,344.),.16,1.)
    +rune(wall,vec2(579.,185.),.61,0.)+rune(wall,vec2(15.,319.),-.51,1.);
  c+=signs*vec3(13.,7.,20.)*(.54+.46*rim);
  vec2 v=((screen-.5)*viewport-pose.xy)/pose.z;
  vec2 b=vec2(sin(angle)*v.x+cos(angle)*v.y,sin(angle)*v.y-cos(angle)*v.x);
  // 亮面由两股窄带卷曲成团。小尺度涡动只改变边缘，不拉出贯穿整幅的条纹。
  vec2 flow=b+vec2(0.,.72*f);
  float large=noise(flow/32.);
  float eddy=noise((flow+vec2(17.*large,-11.*large))/11.);
  float twist=sin(b.y*.081+f*.043+large*4.)*6.+(eddy-.5)*19.;
  float env=1.-smoothstep(104.,160.,abs(b.y));
  float dist=abs(abs(b.x+twist)-(22.+18.*large));
  float smoke=bell(b/vec2(68.,153.))*(.37+.63*eddy);
  float ripple=noise((flow+twist)/5.);
  float strand=dist-1.4-5.8*smoothstep(.22,.74,eddy)+3.*(ripple-.5);
  float plume=smoothstep(.43,.56,large*.54+eddy*.37+.09*ripple)*env;
  float flame=plume*(1.-smoothstep(-1.,1.,strand));
  float loops=abs(length(fract((flow+twist)/29.)-.5)-.29);
  float knots=(1.-smoothstep(.016,.07,loops))*smoothstep(.57,.75,eddy)*env*exp(-dist*.042);
  c+=vec3(46.,-7.,32.)*smoke;
  c+=vec3(68.,10.,58.)*env*exp(-dist*.079)*(.27+.73*large);
  c=mix(c,vec3(252.,86.,226.)+vec3(0.,48.,12.)*eddy,.91*max(flame,knots));
  c+=vec3(97.,59.,104.)*exp(-abs(strand)*.83)*env*smoothstep(.37,.56,eddy);
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
// 沿真实图标的外轮廓取样。大于原平面的部分透明，不把纹理边缘延伸到平面外。
export const RIM = /* glsl */ `
varying vec2 screen;
uniform sampler2D tex;
uniform bool opening,standard;
float coverage(vec2 uv){
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return 0.;
  return texture2D(tex,uv).a;
}
void main(){
  vec2 uv=(vec2(screen.x,1.-screen.y)-.5)*(221./205.)+.5;
  float ink=coverage(uv),rim=0.;
  for(int i=0;i<8;i++){
    float a=float(i)*.785398;
    rim=max(rim,coverage(uv+.027*vec2(cos(a),sin(a))));
  }
  // 剑尖为正，横向从暗刃到亮刃。按贴图格心分区，保留原有像素明暗。
  vec2 cell=(floor(uv*16.)+.5)/16.;
  float along=(cell.x+cell.y-1.)*145.;
  float across=(cell.x-cell.y)*145.;
  float edge=(standard?smoothstep(-44.,-27.,along):1.)*rim*(1.-ink);
  float l=dot(texture2D(tex,uv).rgb,vec3(.24,.64,.12));
  float detail=clamp(sqrt(l)*2.7,.25,1.);
  vec3 steel=mix(vec3(.006,.008,.028),vec3(.05,.052,.125),detail*detail);
  vec3 pearl=mix(vec3(.45,.35,.48),vec3(.82,.69,.82),smoothstep(-12.,12.,across));
  vec3 light=mix(vec3(.003,.002,.023),vec3(.024,.010,.062),detail*detail);
  float band=along-across*.42;
  light=mix(light,vec3(.225,.072,.54),1.-smoothstep(8.,28.,band));
  light=mix(light,vec3(.55,.16,.55),1.-smoothstep(-16.,1.,band));
  light=mix(light,pearl,smoothstep(31.,52.,across-along));
  if(along< -36.)light=steel;
  if(along< -72.&&along> -127.&&abs(across)<16.)light=pearl*.85;
  if(opening)light=mix(light,vec3(.65,.82,1.),along< -36.?.32:.58);
  gl_FragColor=vec4(mix(light,pearl,edge),max(.98*edge,ink*(standard?.98:0.)));
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.;
  if(length(p)*length(vec2(16./9.,1.))/length(vec2(aspect,1.))<radius)discard;
  gl_FragColor=vec4(0.);
}`;
