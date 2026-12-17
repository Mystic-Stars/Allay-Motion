// 林地按舞台坐标分层绘制。揭开时每五帧向外扩一层，边缘在格心采样。
export const WOODLAND = /* glsl */ `
bool oval(vec2 p, vec2 center, vec2 radii) {
  vec2 q=(p-center)/radii;
  return dot(q,q)<1.0;
}

bool forestVisible(vec2 p, float phase) {
  if (phase<1.0) return false;
  if (phase>=11.0) return true;
  p=(floor(p/vec2(10.667,6.0))+0.5)*vec2(10.667,6.0);
  p+=vec2(9.0,6.0)*(rand2(ivec2(p),4u)-0.5);
  if (phase<2.0) return oval(p,vec2(15,345),vec2(40,20));
  if (phase<3.0) return oval(p,vec2(17,336),vec2(63,29)) || oval(p,vec2(82,301),vec2(31,23));
  if (phase<4.0) return oval(p,vec2(18,335),vec2(79,34)) || oval(p,vec2(98,290),vec2(51,51));
  if (phase<5.0) return oval(p,vec2(21,323),vec2(96,52)) || oval(p,vec2(114,269),vec2(60,66)) || p.x<7.0 && p.y>260.0;
  if (phase<6.0) return oval(p,vec2(30,290),vec2(118,78)) || oval(p,vec2(173,255),vec2(128,76))
    || oval(p,vec2(92,331),vec2(87,23)) || oval(p,vec2(6,223),vec2(19,18));
  // 第一支伸向画面上沿，另一支从底边绕过物品下方的空隙。
  if (phase<7.0) return oval(p,vec2(63,236),vec2(18,131)) || oval(p,vec2(69,240),vec2(84,84))
    || oval(p,vec2(224,216),vec2(159,68)) || oval(p,vec2(286,172),vec2(72,84))
    || oval(p,vec2(28,325),vec2(166,42)) || oval(p,vec2(185,328),vec2(96,17));
  bool crown=oval(p,vec2(92,219),vec2(139,135)) || oval(p,vec2(234,199),vec2(141,81))
    || oval(p,vec2(445,151),vec2(99,150)) || oval(p,vec2(54,317),vec2(245,59));
  if (phase<8.0) return crown || oval(p,vec2(91,95),vec2(24,63)) || oval(p,vec2(179,159),vec2(33,71))
    || oval(p,vec2(293,246),vec2(74,67)) || oval(p,vec2(274,332),vec2(125,19));
  if (phase<9.0) return crown || oval(p,vec2(102,130),vec2(94,121)) || oval(p,vec2(292,229),vec2(142,138))
    || oval(p,vec2(389,78),vec2(66,66)) || oval(p,vec2(476,121),vec2(68,50)) || oval(p,vec2(515,277),vec2(60,57))
    || oval(p,vec2(234,335),vec2(149,34)) || oval(p,vec2(550,287),vec2(28,19));
  if (phase<10.0) return crown || oval(p,vec2(95,156),vec2(140,177)) || oval(p,vec2(375,167),vec2(79,235))
    || oval(p,vec2(212,159),vec2(99,109))
    || oval(p,vec2(274,253),vec2(181,134)) || oval(p,vec2(503,93),vec2(95,104)) || oval(p,vec2(534,273),vec2(84,89));
  return !(oval(p,vec2(255,0),vec2(21,49)) || oval(p,vec2(639,0),vec2(50,45)) || oval(p,vec2(638,206),vec2(14,50)));
}

float stripLight(float d, float width) {
  return exp(-abs(d)/width);
}

vec3 forestColor(vec2 p) {
  // 用两层块状叶簇遮住天光，近处树干与横枝另算明暗，地表有分层的反光。
  float cluster=fbm(p/18.0,31u);
  float leaf=vnoise(p/4.1,45u);
  float block=vnoise(snapTo(p,3.5)/5.5,28u);
  float grain=vnoise(p/2.6,65u);
  float reliefLight=0.36*cluster+0.32*leaf+0.20*block+0.12*grain;
  float broken=19.0*(reliefLight-0.5);
  float x=p.x+broken;
  float y=p.y+broken;
  float bark=vnoise(vec2(floor(x/8.0),p.y/95.0),12u);
  float canopy=smoothstep(8.0,46.0,y+cluster*24.0);
  float shaft=stripLight(x+0.32*p.y-288.0,52.0)*canopy;
  // 光柱上方被横枝切断，远处的叶冠有两团偏青的透光区。
  shaft*=smoothstep(24.0,43.0,y);
  float crownLight=stripLight(x-220.0,32.0)*smoothstep(23.0,36.0,y)*(1.0-smoothstep(68.0,95.0,y));
  float clearing=stripLight(x-374.0,30.0)*stripLight(y-92.0,37.0);
  float foliage=smoothstep(0.23,0.77,reliefLight);
  float branches=1.0-smoothstep(2.7,5.8,abs(mod(y-0.10*p.x+9.0,16.0)-8.0));
  float upper=(1.0-smoothstep(113.0,142.0,x))*smoothstep(25.0,37.0,y)*(1.0-smoothstep(105.0,120.0,y-0.10*x));
  float trunk=(1.0-smoothstep(11.0,16.0,abs(x+0.055*y-45.0)))*(1.0-smoothstep(169.0,202.0,y));
  float shadow=max(upper*(0.54+0.46*branches),trunk);
  float beam=stripLight(x-74.0,12.0)*stripLight(y-229.0,34.0);
  float light=(10.0+12.0*bark+9.0*foliage+shaft*(13.0+64.0*foliage))*(0.78+0.43*foliage);
  light+=32.0*stripLight(x-284.0,26.0)*stripLight(y-105.0,94.0)*foliage;
  light+=beam*(42.0+37.0*foliage);
  light*=1.0-0.31*shadow;
  light+=7.8*upper+3.3*trunk;
  light+=(crownLight*52.0+clearing*92.0)*(0.32+1.34*foliage);
  light+=stripLight(x-257.0,33.0)*stripLight(y-167.0,70.0)*35.0;
  light+=stripLight(x-315.0,30.0)*stripLight(y-102.0,25.0)*45.0;
  light+=stripLight(x-226.0,10.0)*stripLight(y-4.0,7.0)*35.0;
  light+=stripLight(p.x-234.0+0.78*p.y,5.1)*stripLight(p.y,7.2)*85.0;
  float rimLight=smoothstep(609.0,645.0,p.x)*(1.0-smoothstep(92.0,154.0,p.y));
  light+=rimLight*(23.0+41.0*foliage)*smoothstep(9.0,24.0,p.y);
  light+=stripLight(p.x-638.0,6.0)*stripLight(p.y-24.0,7.0)*43.0;
  light+=stripLight(x-617.0,26.0)*stripLight(y-228.0,35.0)*85.0;
  light+=stripLight(p.x-604.0,6.4)*stripLight(p.y,4.2)*53.0;
  float gap=1.0-smoothstep(12.0,19.0,abs(x-265.0+0.013*y));
  gap*=smoothstep(28.0,38.0,y)*(1.0-smoothstep(91.0,149.0,y));
  gap*=1.0-0.63*stripLight(y+0.32*x-148.0,2.6);
  float bank=(1.0-smoothstep(49.0,57.0,x-0.22*(p.y-256.0)))*smoothstep(242.0,253.0,y)*(1.0-smoothstep(282.0,295.0,y));
  bank*=1.0-0.46*stripLight(x-20.0,9.0)*(1.0-smoothstep(250.0,266.0,y));
  float horizon=286.0+0.059*(p.x-250.0)+0.65*broken;
  float d=p.y-horizon;
  float grass=vnoise(vec2(x/7.0,y/12.0),19u);
  float glint=stripLight(d,9.0)*(0.32+0.68*smoothstep(100.0,195.0,p.x));
  float earth=40.0+23.0*foliage+14.0*grass-0.25*d+0.037*(x-240.0);
  light=mix(light,earth,smoothstep(-2.0,6.0,d));
  light+=7.0*stripLight(d-19.0,9.0);
  light+=glint*(75.0+58.0*grass)+stripLight(d-8.0,3.0)*15.0*foliage;
  light+=stripLight(x-315.0,3.2)*stripLight(y-269.0,6.4)*111.0;
  light+=stripLight(x-271.0,3.5)*stripLight(y-7.0,5.0)*200.0;
  // 最右侧地面在反光后有一段暗带，退场时留在右下角。
  float darkBank=smoothstep(612.0,633.0,p.x)*smoothstep(317.0,324.0,p.y);
  light=mix(light,49.0+10.0*foliage,darkBank);
  light+=stripLight(p.x-615.0,7.0)*stripLight(p.y-352.0,7.0)*28.0;
  light+=stripLight(p.x-633.0,5.0)*stripLight(p.y-344.0,4.0)*28.0;
  vec3 rgb=vec3(0.34,1.0,1.10)*light;
  rgb=mix(rgb,vec3(105,186,199)*(0.84+0.32*foliage),bank);
  rgb=mix(rgb,vec3(245,255,255),gap*(0.84+0.16*foliage));
  vec3 c=clamp(rgb/255.0,0.0,1.0);
  return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c));
}
`;
