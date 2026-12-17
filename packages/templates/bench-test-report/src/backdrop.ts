// 同一个弧面裁掉背景和前景，靠近两端的弯曲量单独随时间变化。
export const VERTEX = /* glsl */ `
varying vec2 p;
void main(){
  p=vec2(uv.x,1.-uv.y)*vec2(960.,540.);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const WIPE = /* glsl */ `
varying vec2 p;
uniform float middle,bend,direction;
float insideArc(){
  float y=(p.y-270.)/270.;
  return (middle-p.x)*direction-bend*y*y;
}`;
export const MASK = /* glsl */ `${WIPE}
void main(){
  if(insideArc()>0.) discard;
  gl_FragColor=vec4(0.);
}`;

// 远景林间亮口、台阶、树冠和地面分层绘制。颜色在 sRGB 下拟合，输出前转回线性。
export const FOREST = /* glsl */ `${WIPE}
uniform float zoom, aspect;
float noise2(vec2 p0){
  vec2 cell=floor(p0), f=fract(p0);
  f=f*f*(3.-2.*f);
  vec4 h=fract(sin(dot(cell,vec2(37.2,91.7))+vec4(0.,37.2,91.7,128.9))*43758.54);
  return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
}
float box(vec2 q,vec2 center,vec2 halfSize,float blur){
  vec2 d=abs(q-center)-halfSize;
  return 1.-smoothstep(-blur,blur,max(d.x,d.y));
}
void main(){
  float d=insideArc();
  if(d < -10.) discard;
  // 按画幅裁切远景，弧形遮罩仍按整幅计算。
  vec2 extent=vec2(min(1.,aspect*9./16.),min(1.,16./(9.*aspect)));
  vec2 q=(p-vec2(480.,270.))*extent/zoom+vec2(480.,270.);
  float fine=noise2(q/6.5), n=noise2(q/14.), clouds=noise2(q/43.);
  float leaves=0.48*fine+0.37*n+0.15*clouds;
  vec2 r=q+vec2(8.*(n-.5),12.*(leaves-.5));
  float sky=box(r,vec2(401.,133.),vec2(23.,75.),7.);
  sky=max(sky,box(r,vec2(368.,216.),vec2(18.,23.),10.));
  // 开口上缘的树冠、横枝与右侧漏光的叶丛。
  sky*=1.-.87*box(r,vec2(408.,60.),vec2(10.,9.),6.);
  sky*=1.-.72*box(r+vec2(0.,.38*(r.x-408.)),vec2(410.,91.),vec2(17.,3.),4.);
  sky*=1.-.8*box(r,vec2(409.,105.),vec2(16.,3.),4.);
  sky*=1.-.76*box(r,vec2(421.,165.),vec2(9.,52.),6.)*smoothstep(.2,.75,leaves);
  sky=max(sky,.49*box(r,vec2(417.,48.),vec2(4.),5.));
  float grove=box(r,vec2(357.,221.),vec2(50.,151.),13.);
  grove=max(grove,box(r,vec2(310.,218.),vec2(72.,102.),20.));
  grove=max(grove,box(r,vec2(409.,272.),vec2(47.,135.),20.));
  grove=max(grove,box(r,vec2(537.,225.),vec2(67.,69.),18.));
  float tree=box(r,vec2(428.,333.),vec2(22.,70.),9.)+box(r,vec2(324.,348.),vec2(16.,59.),10.);
  // 地面光带随透视向右展宽，台阶前留出一段暗面。
  float depth=smoothstep(250.,790.,q.x);
  float floorY=396.+q.x*.078;
  float path=1.-smoothstep(5.+depth*8.,17.+depth*17.,abs(r.y-floorY));
  float terrace=box(r,vec2(811.,334.),vec2(40.,26.),6.)+box(r,vec2(895.,328.),vec2(47.,39.),14.);
  float ground=smoothstep(floorY-8.,floorY+4.,q.y)*(1.-smoothstep(449.,528.,q.y));
  float vignette=1.-smoothstep(.42,1.21,length((p-vec2(476.,293.))/vec2(573.,347.)));
  float value=7.+vignette*(14.+10.*clouds);
  value+=grove*(9.+73.*leaves*leaves)*(1.-.6*tree);
  value+=vignette*max(0.,1.-length((q-vec2(384.,236.))/vec2(122.,170.)))*39.;
  value+=terrace*(5.+21.*leaves)+ground*(3.+9.*n);
  value+=path*(18.+38.*leaves)*(1.-.22*depth-.24*smoothstep(752.,830.,q.x))*smoothstep(120.,295.,q.x);
  value+=box(r,vec2(363.,389.),vec2(26.,29.),12.)*(10.+16.*n);
  value+=box(r,vec2(473.,400.),vec2(5.,12.),6.)*39.;
  value*=.52+.48*vignette;
  // 暗部的横梁、树干及台阶边界。
  float beams=box(r,vec2(119.,155.),vec2(133.,25.),9.)+box(r,vec2(778.,284.),vec2(61.,9.),5.);
  beams+=box(r,vec2(787.,126.),vec2(12.,139.),6.)+box(r,vec2(481.,285.),vec2(23.,115.),9.);
  beams+=box(r,vec2(133.,109.),vec2(135.,8.),4.)+box(r,vec2(124.,183.),vec2(122.,6.),5.);
  value*=1.-.42*min(1.,beams);
  value+=box(r,vec2(186.,190.),vec2(58.,8.),6.)*leaves*16.;
  value+=box(r,vec2(418.,380.),vec2(64.,5.),5.)*leaves*24.;
  value+=box(r,vec2(548.,450.),vec2(180.,20.),22.)*n*7.;
  vec3 c=vec3(1.,.124,1.33)*value;
  c=mix(c,vec3(154.,131.,163.)*(.77+.25*n),sky);
  // 右下两级远灯和左下沿的小块反光。
  vec2 lightPos=mix(q,r,.35);
  vec2 corner=abs(lightPos-vec2(683.,356.))-vec2(14.,42.);
  float lamp=1.-smoothstep(1.,14.,length(max(corner,0.)));
  float stepLight=box(r,vec2(654.,383.),vec2(11.,26.),10.);
  float core=1.-smoothstep(5.,30.,abs(lightPos.y-364.));
  float rim=1.-smoothstep(1.,24.,abs(lightPos.x-664.));
  vec3 casing=mix(vec3(155.,23.,196.),vec3(181.,65.,231.),rim);
  vec3 glow=mix(casing,vec3(206.,171.,216.),core);
  float lowerRim=smoothstep(675.,700.,q.x);
  glow=mix(glow,mix(vec3(127.,27.,162.),vec3(144.,80.,169.),lowerRim),.86*smoothstep(369.,391.,q.y));
  c=mix(c,glow,lamp*.92);
  c=mix(c,mix(vec3(117.,38.,159.),vec3(166.,120.,181.),core),stepLight*.9);
  c+=vec3(51.,6.,68.)*box(r,vec2(645.,405.),vec2(36.,16.),12.)*(1.-lamp)*(.4+leaves);
  c=mix(c,vec3(71.,39.,83.),.84*box(r,vec2(34.,398.),vec2(63.,31.),15.));
  c+=vec3(31.,16.,36.)*box(r,vec2(8.,365.),vec2(10.,18.),8.);
  c*=1.-.6*box(r,vec2(74.,368.),vec2(41.,10.),6.);
  c+=vec3(3.,1.,4.)*(fine-.5);
  c=clamp(c/255.,0.,1.);
  c=mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
  gl_FragColor=vec4(c,smoothstep(-8.,8.,d));
  #include <colorspace_fragment>
}`;
