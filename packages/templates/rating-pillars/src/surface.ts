const UV = /* glsl */ `
varying vec2 screen;
uniform float f,aspect,radius;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
// 默认标题用方头字，自定义内容用运行时墨迹。每个字各自从中轴展开，裂纹以局部坐标定位，倒拖时不漂移。
export const LETTER = /* glsl */ `
varying vec2 screen;
uniform sampler2D ink;
uniform vec2 extent;
uniform float fade,seed,depth,softness;
uniform bool crimson;
float glyph(vec2 p){
  vec2 uv=p/extent;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(ink,uv).r;
}
vec2 layers(vec2 p){
  float face=glyph(p),side=face;
  for(int i=1;i<=10;i++){
    if(side>.5)break;
    side=glyph(p-vec2(0.,depth*float(i)*.1));
  }
  return vec2(face,side);
}
void main(){
  vec2 p=screen*(extent+vec2(0.,depth)+8.)-4.;
  vec2 coverage=layers(p);
  if(softness>0.){
    vec2 sum=vec2(0.);
    for(int i=0;i<8;i++){
      float angle=2.4*float(i);
      vec2 stepSize=vec2(cos(angle),sin(angle))*(.72+.34*float(i));
      sum+=layers(p+stepSize*softness);
    }
    coverage=mix(coverage,sum*.125,softness*.82);
  }
  if(coverage.y<.001)discard;
  float face=coverage.x/coverage.y;
  vec3 front=crimson?vec3(.396,0.,.011):vec3(.86,.96,1.);
  vec3 wall=crimson?vec3(.083,0.,.004):vec3(.21,.215,.23);
  vec2 cell=floor(p*vec2(1.,.67));
  float seam=mod(cell.y+floor(cell.x*.22)+seed*5.,13.);
  float chip=step(seam,.5)*step(.42,fract(cell.x*.097+seed*.24));
  float split=step(abs(cell.x-floor(cell.y*.14)-seed*3.-3.),.51)*step(.71,screen.y);
  vec3 c=mix(wall,front,face)*(1.-.65*max(chip,split));
  c=mix(c,vec3(dot(c,vec3(.25,.6,.15))),fade);
  gl_FragColor=vec4(c,coverage.y);
  #include <colorspace_fragment>
}`;
export const CORNER = /* glsl */ `
varying vec2 screen;
uniform float softness,size;
void main(){
  vec2 d=abs(screen-.5)*28.-size*.5;
  float width=max(.01,softness*4.8);
  vec2 edge=1.-smoothstep(vec2(-width),vec2(width),d);
  gl_FragColor=vec4(vec3(.98,.96,.98),edge.x*edge.y*softness);
  #include <colorspace_fragment>
}`;
export const GRAY = /* glsl */ `
varying vec2 screen;
uniform sampler2D tex;
uniform float fade;
uniform bool standard;
void main(){
  vec4 t=texture2D(tex,vec2(screen.x,1.-screen.y));
  if(t.a<.5)discard;
  float l=dot(t.rgb,vec3(.27,.59,.14));
  vec3 color=mix(vec3(.004,.001,.008),vec3(.27,.006,.078),smoothstep(.012,.14,l));
  color+=vec3(.33,.01,.08)*smoothstep(.52,.92,screen.y)*smoothstep(.04,.2,l);
  float gray=dot(color,vec3(.32,.54,.14));
  gl_FragColor=standard?vec4(mix(color,vec3(gray),fade),.89+.11*fade):vec4(vec3(l),fade);
  #include <colorspace_fragment>
}`;
export const ROOM = /* glsl */ `${UV}
uniform float fade;
float glow(vec2 p){return exp(-dot(p,p));}
float wall(vec2 p,vec2 center,vec2 extent){
  vec2 d=abs(p-center)-extent;
  return 1.-smoothstep(-10.,10.,max(d.x,d.y));
}
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect))+vec2(320.,180.);
  vec2 q=p-vec2(320.,180.);
  vec2 uv=p+vec2(f*.024,0.);
  float m=.0;
  for(int i=0;i<4;i++){
    vec2 x=uv/vec2(72.,52.); vec2 cell=floor(x); vec2 a=fract(x);a=a*a*(3.-2.*a);
    vec4 t=dot(cell,vec2(7.34,43.1))+vec4(0.,7.34,43.1,50.44);
    vec4 w=fract(sin(t)*1243.73);
    m+=mix(mix(w.x,w.y,a.x),mix(w.z,w.w,a.x),a.y)*pow(.64,float(i));uv*=1.97;
  }
  // 低照度的建筑轮廓基本固定。左侧门洞、右上凹口和底部横梁各有独立的高度。
  float fog=m-1.15;
  float light=41.+13.*fog+24.*glow(q/vec2(204.,113.));
  light+=18.*wall(p,vec2(114.,163.),vec2(28.,81.));
  light+=29.*wall(p,vec2(143.,246.),vec2(51.,27.));
  light-=32.*wall(p,vec2(223.,172.),vec2(83.,44.));
  light-=18.*wall(p,vec2(286.,176.),vec2(23.,38.));
  light-=39.*wall(p,vec2(86.,257.),vec2(33.,11.));
  light-=17.*wall(p,vec2(241.,307.),vec2(179.,8.));
  light+=23.*glow((p-vec2(449.,314.))/vec2(53.,23.));
  light+=29.*glow((p-vec2(308.,91.))/vec2(57.,35.));
  light-=41.*wall(p,vec2(583.,134.),vec2(26.,28.));
  light-=20.*wall(p,vec2(554.,118.),vec2(15.,13.));
  light+=46.*wall(p,vec2(552.,211.),vec2(16.,62.));
  light+=42.*wall(p,vec2(538.,246.),vec2(63.,28.));
  // 三处较亮的雾团随时间缓慢翻动。侧框下方仍透出低频亮区。
  float mist=glow((p-vec2(173.,27.))/vec2(47.,34.));
  float swirl=sin(p.x*.13+fog*4.)*cos(p.y*.147-fog*3.);
  light+=(54.+43.*fog+.04*min(f,300.)+22.*swirl)*mist;
  light+=(52.+17.*fog)*glow((p-vec2(526.,80.))/vec2(67.,35.));
  light+=(87.+63.*fog)*glow((p-vec2(388.,170.))/vec2(47.,52.));
  light+=44.*glow((p-vec2(20.,123.))/vec2(17.,18.));
  light+=(51.+17.*swirl)*glow((p-vec2(320.,347.))/vec2(77.,32.));
  light*=1.-.82*smoothstep(.69,1.21,length(q/vec2(314.,275.)));
  light=max(light,5.);
  vec3 c=vec3(light,.063*light,.206*light);
  c=mix(c,vec3(dot(c,vec3(.405,.475,.12))),fade);
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
void main(){
  vec2 grid=vec2(60.);
  vec2 p=((floor(screen*grid)+.5)/grid-.5)*vec2(aspect,1.);
  if(length(p)*734./length(vec2(aspect,1.))<radius)discard;
  gl_FragColor=vec4(0.);
}`;
