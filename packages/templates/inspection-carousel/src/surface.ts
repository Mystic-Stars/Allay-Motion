export const MASK = /* glsl */ `
varying vec2 screen;
uniform float radius,aspect,f;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.;
  // 揭幕圆心在画面下方。退出从中间挖孔，边角最后消失。
  if(f<357.?length(p-vec2(0.,349.))<radius:length(p)*2.04/length(vec2(aspect,1.))>radius)discard;
  gl_FragColor=vec4(0.);
}`;

export const VIEW = /* glsl */ `
varying vec2 screen;
uniform float aspect,zoom;
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){vec2 q=floor(p);vec2 u=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(hash(q),hash(q+vec2(1.,0.)),u.x),mix(hash(q+vec2(0.,1.)),hash(q+1.),u.x),u.y);}
float box(vec2 p,vec2 center,vec2 halfSize){
  vec2 q=abs(p-center)-halfSize;
  return 1.-smoothstep(-6.,6.,max(q.x,q.y));
}
float glow(vec2 p){return exp(-dot(p,p));}
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect))/zoom+vec2(320.,180.);
  // 虚焦远景按深浅分层。树冠的轮廓随背景放大，横向台阶保持水平。
  float n=noise(p/13.)+.6*noise(p/7.)-.8;
  float detail=noise(p/vec2(42.,28.))-.5;
  vec2 rough=p+vec2(9.*noise(p/21.),11.*noise(p/16.))-vec2(5.);
  float sky=161.+48.*glow((p-vec2(382.,55.))/vec2(98.,22.));
  float skyline=54.+5.*cos(p.x*.03)+4.*sin(p.x*.08)+13.*(noise(p/21.)-.5);
  float trees=smoothstep(skyline-5.,skyline+6.,rough.y);
  trees=max(trees,box(rough,vec2(44.,67.),vec2(67.,54.)));
  trees=max(trees,box(rough,vec2(97.,24.),vec2(16.,24.)));
  trees=max(trees,box(rough,vec2(144.,48.),vec2(43.,26.)));
  trees=max(trees,box(rough,vec2(170.,6.),vec2(16.,7.)));
  trees=max(trees,box(rough,vec2(174.,29.),vec2(5.,31.)));
  trees=max(trees,box(rough,vec2(271.,51.),vec2(17.,24.)));
  trees=max(trees,box(rough,vec2(294.,22.),vec2(7.,28.)));
  trees=max(trees,box(rough,vec2(305.,12.),vec2(15.,5.)));
  trees=max(trees,box(rough,vec2(467.,44.),vec2(24.,27.)));
  trees=max(trees,box(rough,vec2(450.,35.),vec2(15.,12.)));
  float horizon=113.+21.*detail+14.*n-63.*smoothstep(152.,288.,p.y);
  float blue=mix(sky,horizon,trees);
  blue-=trees*(31.*(1.-smoothstep(28.,199.,p.x))+23.*glow((p-vec2(475.,35.))/vec2(61.,42.)));
  blue-=30.*glow((p-vec2(526.,7.))/vec2(75.,60.));
  blue+=21.*glow((p-vec2(238.,174.))/vec2(114.,85.));
  blue+=17.*glow((p-vec2(408.,148.))/vec2(35.,59.));
  blue-=42.*box(rough,vec2(585.,142.),vec2(67.,39.));
  blue-=28.*box(rough,vec2(567.,118.),vec2(40.,42.));
  // 左侧低墙上有两排窄台阶。立面和顶面分别取色，缝的宽度由离焦半径决定。
  float bricks=noise(p/vec2(29.,16.))-.5;
  vec2 block=p+vec2(0.,3.2*n+1.7*detail);
  float wall=box(rough,vec2(229.,211.),vec2(119.,27.));
  float coping=box(block,vec2(220.,190.),vec2(43.,9.));
  blue=mix(blue,136.+12.*sin((block.y-186.)*.33)+47.*bricks+46.*coping,wall);
  float stair=box(block,vec2(190.,249.),vec2(212.,24.));
  float lit=cos((block.y-245.)*.31);
  float joint=smoothstep(.29,.49,abs(fract((block.x+6.*n)/32.+floor(block.y/16.)*.5)-.5));
  blue=mix(blue,149.+15.*lit+36.*bricks+24.*cos((p.x-252.)*.012)-10.*joint,stair);
  blue+=22.*box(block,vec2(229.,233.),vec2(108.,6.));
  blue+=28.*box(rough,vec2(416.,197.),vec2(20.,9.));
  blue+=31.*box(p,vec2(402.,266.),vec2(28.,9.));
  blue+=38.*box(rough,vec2(482.,215.),vec2(66.,12.));
  blue+=64.*box(rough,vec2(481.,243.),vec2(56.,12.));
  blue+=39.*box(rough,vec2(623.,201.),vec2(26.,30.));
  blue+=21.*box(p,vec2(201.,308.),vec2(96.,3.));
  blue+=39.*box(p,vec2(137.,288.),vec2(27.,8.));
  blue+=97.*box(p,vec2(224.,288.),vec2(31.,9.));
  blue+=60.*box(rough,vec2(211.,326.),vec2(51.,34.));
  blue+=38.*box(block,vec2(329.,312.),vec2(71.,16.));
  blue+=72.*box(block,vec2(301.,359.),vec2(83.,9.));
  blue+=43.*box(rough,vec2(562.,335.),vec2(11.,16.));
  blue+=46.*box(block,vec2(541.,354.),vec2(39.,4.));
  float trunk=max(box(rough,vec2(39.,215.),vec2(13.,67.)),box(rough,vec2(580.,225.),vec2(17.,87.)));
  blue=mix(blue,61.+12.*detail,trunk);
  blue+=38.*box(block,vec2(16.,241.),vec2(26.,12.));
  blue+=(11.*n+6.*detail);
  blue*=1.-.42*smoothstep(192.,363.,abs(p.x-320.));
  blue*=1.-.18*smoothstep(272.,360.,p.y);
  vec3 c=vec3(.435*blue+1.,.46*blue-10.,blue);
  c.g+=max(0.,(85.-blue)*.125);
  gl_FragColor=vec4(pow((max(vec3(0.),c)/255.+.055)/1.055,vec3(2.4)),1.);
  #include <colorspace_fragment>
}`;

export const TRIM = /* glsl */ `
varying vec2 screen;
uniform float f;
float corner(vec2 p){
  // 折角的横、竖笔略向中心弯入。最下的短折只有三格，第三个小方孔下方留空。
  p.x-=1.25*sin(clamp(p.y/80.,0.,1.)*3.141593);
  p.y-=1.1*sin(clamp(p.x/76.,0.,1.)*3.141593);
  vec2 q=floor(p/vec2(3.92,3.96));
  if(min(q.x,q.y)<0.||max(q.x,q.y)>=20.)return 0.;
  // 从第三个方孔右下方起笔，先露出向右、向下的直角。
  if(length(p-vec2(20.,24.))>max(0.,(f-32.)*3.9))return 0.;
  if(f<36.&&(q.x<4.||q.y<5.))return 0.;
  float x=q.x,y=q.y;
  if((x<=2.||x>=4.&&x<=6.)&&y<=2.&&!(y==1.&&(x==1.||x==5.)))return 1.;
  if(x<=2.&&y>=5.&&y<=7.&&!(x==1.&&y==6.))return 1.;
  if(x==2.&&y<=5.||x==4.&&y<=9.||y==3.&&x>=2.&&x<=4.)return 1.;
  if(y==5.&&x<=8.||x==8.&&y<=5.||y==0.&&x>=8.&&x<=10.)return 1.;
  if(x==10.&&y<=2.||y==2.&&x>=10.&&x<=14.||x==14.&&y<=2.||y==0.&&x>=14.&&x<=18.)return 1.;
  if(y==9.&&x<=4.||x==0.&&y>=9.&&y<=11.||y==11.&&x<=2.)return 1.;
  if(x==2.&&y>=11.&&y<=14.||y==14.&&x<=2.||x==0.&&y>=14.)return 1.;
  return 0.;
}
void main(){
  vec2 p=screen*vec2(640.,360.);
  vec2 q=abs(p-vec2(320.,180.));
  vec2 b=p.x<320.?p-vec2(31.,28.7):vec2(605.,328.)-p;
  float arrow=q.x+floor((q.y+1.)/4.)*4.;
  if(corner(b)>0.)gl_FragColor=vec4(.58,.75,.80,1.);
  else if(corner(b-3.6)>0.||corner(b-1.8)>0.)gl_FragColor=vec4(.001,.001,.005,.73);
  else if(q.x>=238.&&arrow<276.&&q.y<30.){
    float g=q.x<241.||arrow>=272.||q.y>26.? .001:arrow>265.? .57:.25;
    if(p.y>180.&&g>.01)g=arrow>265.? .04:.25;
    gl_FragColor=vec4(vec3(g),1.);
  }else discard;
  #include <colorspace_fragment>
}`;

// 只处理本机平面物品。由原贴图的亮度分出深蓝、冰蓝和白色高光，轮廓不另画。
export const COOL = /* glsl */ `
varying vec2 screen;
uniform sampler2D tex;
uniform bool bow;
void main(){
  vec4 pixel=texture2D(tex,vec2(screen.x,1.-screen.y));
  if(pixel.a<.5)discard;
  float value=dot(pixel.rgb,vec3(.28,.58,.14));
  if(bow)value=pow(value,.49)*1.52;
  vec3 color=mix(vec3(.002,.006,.025),vec3(.095,.20,.58),smoothstep(.012,.24,value));
  color=mix(color,vec3(.88,.96,1.),smoothstep(.47,.94,value));
  float glint=1.-texture2D(tex,vec2(screen.x-.014,1.-screen.y+.014)).a;
  color=mix(color,vec3(.94,.99,1.),glint*smoothstep(.09,.35,value));
  gl_FragColor=vec4(color,.93);
  #include <colorspace_fragment>
}`;
