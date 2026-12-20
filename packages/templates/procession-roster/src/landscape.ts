import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 屏风沿纵轴展开，屏画和门架各有自己的坐标。配色按 8 位 sRGB 设计，最后统一转线性。
export const landscape = /* glsl */ `
varying vec2 screen;
uniform vec2 extent;
uniform float frame, gate, spread, arrival;
uniform vec3 accent;
uniform bool solid;
${GLSL_NOISE}

float stripe(float x, float r) {
  return 1. - smoothstep(r - .4, r + .4, abs(x));
}
float band(float x, float lo, float hi) {
  return smoothstep(lo - .4, lo + .4, x) * (1. - smoothstep(hi - .4, hi + .4, x));
}
float lamp(vec2 p, vec2 r) {
  vec2 d = p/r;
  return exp(-dot(d,d));
}
float beam(vec2 p, vec2 a, vec2 b, float w) {
  vec2 ab = b-a;
  return stripe(length(p-a-ab*clamp(dot(p-a,ab)/dot(ab,ab),0.,1.)),w);
}

// 远山、塔楼、左右各一株带分枝的花树、丝网半调和细碎的亮点。
vec3 painting(vec2 p, float grain) {
  float x = p.x;
  float y = p.y;
  float dx = abs(x-325.);
  float edge = smoothstep(10.,259.,dx);
  float sun = lamp(p-vec2(323.,202.),vec2(127.,95.));
  float haze = clamp(1.-edge*.74 + .12*sin(.034*y) + .13*grain,0.,1.);
  vec3 paper = mix(vec3(231,43,65),vec3(249,210,215),haze);
  float ridge = 151. - 51.*lamp(p.xx-vec2(417.),vec2(49.)) - 25.*sin(.048*x+.5)
               + 21.*(fbm(vec2(x*.044,4.),7u)-.5);
  paper += vec3(1,14,10)*sin((y-56.)*.07);
  paper = mix(paper,vec3(236,133,148),.45*smoothstep(ridge-1.,ridge+1.,y));
  paper = mix(paper,vec3(254.,240.,239.),sun);
  float tower = stripe(x-252.,8.) * band(y,123.,166.);
  tower = max(tower, stripe(x-252.,1.) * band(y,100.,137.));
  for(int i=0;i<3;i++) {
    float n = float(i);
    float roof = 129.+n*10.-.015*(x-252.)*(x-252.);
    tower = max(tower, stripe(x-252.,19.+n*3.)*band(y,roof,roof+5.));
  }
  paper = mix(paper,vec3(207,28,48),tower*.86);
  vec2 q = vec2(dx, y + (x<325. ? 0. : -8.));
  float branch = max(beam(q,vec2(279.,236.),vec2(188.,165.),4.),
                     beam(q,vec2(252.,166.),vec2(173.,170.),2.4));
  branch = max(branch,beam(q,vec2(232.,189.),vec2(194.,121.),1.6));
  branch = max(branch,beam(q,vec2(225.,162.),vec2(149.,142.),1.2));
  branch = max(branch,beam(q,vec2(173.,171.),vec2(132.,160.),1.1));
  float mass = fbm(p*vec2(.038,.072),18u);
  float bough = lamp(q-vec2(225.,149.),vec2(89.,50.)) + .66*lamp(q-vec2(165.,166.),vec2(70.,20.));
  float flowers = smoothstep(.58,.88,bough*.55 + mass*.72 + grain*.23);
  paper = mix(paper,vec3(220,13,37),.73*flowers);
  paper = mix(paper,vec3(121,9,24),branch*.89);
  paper += vec3(-3.,18.,15.)*smoothstep(72.,151.,dx)*band(y,50.,161.);
  paper -= vec3(8.,18.,16.)*stripe(x-188.,42.)*band(y,51.,117.);
  paper += vec3(3.,65.,51.) * smoothstep(.53,.72,mass + .22*grain)*min(1., bough);
  float dots = stripe(length(mod(p,3.3)-1.65),.8);
  paper -= vec3(1,23,20)*dots*smoothstep(.39,.67,mass);
  float mote = step(.935,rand2(ivec2(floor(p/1.8)),5u));
  paper += vec3(2.,48.,42.)*mote*bough;
  return mix(paper,vec3(230.,33.,51.),.77*smoothstep(189.,264.,y));
}

vec3 shrine(vec2 p, vec3 base) {
  vec2 d = vec2(abs(p.x-323.),p.y-gate);
  float x = d.x;
  float y = d.y;
  if (x>98. || y< -14. || p.y>254.) return base;
  vec3 col = base;
  float curve = .00104*x*x;
  float bar = y - 39. + x*.018;
  vec3 beamColor = mix(vec3(58,9,15),vec3(184,24,39),smoothstep(-5.,4.,bar));
  col = mix(col,beamColor,stripe(bar,5.7)*stripe(x,62.));
  float u = x-42.+.015*y;
  vec3 postColor = mix(vec3(189,25,44),vec3(92,11,19),smoothstep(-4.,6.,u));
  postColor += vec3(60,38,38)*stripe(u+3.5,1.1) + vec3(23,41,36)*smoothstep(51.,125.,y);
  col = mix(col,postColor,stripe(u,6.3)*step(10.,y));
  col = mix(col,vec3(119,10,25),stripe(u,7.8)*band(y,17.,26.));
  col = mix(col,vec3(33,11,16),stripe(x,71.)*band(y+curve*.65,10.,21.));
  col = mix(col,mix(vec3(34,10,16),vec3(154,16,31),smoothstep(4.,15.,y+curve)),
            stripe(x,83.)*band(y+curve*.85,3.,15.));
  float top = y+curve;
  float tile = fract((x+.27*top)*.328);
  vec3 ceramic = mix(vec3(68,13,22),vec3(223,64,79),smoothstep(.25,.94,tile));
  ceramic += vec3(46.,29.,30.)*stripe(top+3.,.95);
  col = mix(col,ceramic,band(top,-4.,5.)*stripe(x,91.+top*.45));
  col = mix(col,vec3(36.,11.,17.),band(top,5.,8.)*stripe(x,96.-(top-5.)*2.));
  return col;
}

float foot(vec2 p, float x, float y, float w) {
  vec2 q = (p-vec2(x,y))/vec2(w,w*.16);
  return (1.-smoothstep(.88,1.08,length(q))) + .54*lamp(q,vec2(.8,3.5));
}
vec3 floorLight(vec2 p, float grain) {
  float x = p.x-323.;
  float depth = max(0.,p.y-245.);
  float lit = lamp(vec2(x,depth),vec2(237.,100.));
  float rays = sin(atan(x,depth+7.)*9.+.16*grain);
  float seam = stripe(x+.54*depth-5.,7.)-stripe(x-1.,2.);
  vec3 c = vec3(39,19,23) + vec3(189,11,30)*lit;
  c.r += 12.*rays*lit + 38.*seam*lit + grain*12.;
  c.r += 48.*lamp(vec2(x,depth-81.),vec2(101.,55.));
  float contact = foot(p,162.,286.,27.)+foot(p,232.,294.,32.)+
    foot(p,323.,308.,39.)+foot(p,421.,289.,32.)+arrival*foot(p,497.,282.,27.);
  c *= 1. - .32*min(contact,1.6);
  // 镜面反射在接地点最窄，沿地板向镜头扩散。
  float w = 12.+depth*.074;
  float reflection = lamp(vec2((abs(x)-161.)/w, (depth-52.)/21.),vec2(1.))
    + lamp(vec2((abs(x)-93.)/w, (depth-66.)/25.),vec2(1.));
  c *= 1. - .28*reflection;
  return c;
}
void main() {
  vec2 p=(screen-.5)*extent+vec2(320.,180.);
  float x=abs(p.x-325.);
  float y=p.y;
  float grain = vnoise(p*.48,21u)-.5;
  float glow = lamp(vec2(x,y-158.),vec2(225.,140.));
  vec3 c = vec3(23,14,16) + vec3(178,-9,12)*glow;
  c.r += 36.*lamp(vec2(p.x-376.,y-50.),vec2(100.,70.));
  float sector = atan(p.x-325.,202.-y);
  c.r += (.48+.52*cos(16.*sector))*58.*glow;
  float left = p.x<325. ? 1. : 0.;
  float floorY = 244.+.065*x;
  if(y>floorY) c = floorLight(p,grain);
  float outer = 218.+left;
  float span = mix(2.,34.+left*2.,spread);
  float wing = stripe(x-outer,span)*band(y,106.-(x-outer)*.093,floorY-2.);
  float width = 102.*spread;
  float inner = stripe(x-121.,width*.5)*band(y,71.-x*.13,floorY);
  float center = stripe(p.x-322.,63.*spread)*band(y,68.,floorY);
  float panel = max(max(wing,inner),center);
  if(panel>0.) c=mix(c,painting(p,grain),panel);
  c.r += 70.*exp(-abs(x-172.)*.055)*band(y,47.,251.);
  c.r += 52.*exp(-abs(y-71.+x*.13)*.09)*stripe(x,175.);
  c = shrine(p,c);
  float flare = lamp(p-vec2(325.,229.),vec2(61.,26.));
  c += vec3(56.,39.,41.)*flare;
  float pulse = smoothstep(130.,157.,frame)*(1.-smoothstep(167.,185.,frame));
  c += vec3(79.,3.,10.)*pulse*lamp(p-vec2(-18.,198.),vec2(114.,165.));
  c += vec3(46.,4.,10.)*lamp(p-vec2(689.,275.),vec2(147.,110.));
  c += grain*3.;
  vec3 rgb=clamp(c/255.,0.,1.);
  vec3 linear=mix(rgb/12.92,pow((rgb+.055)/1.055,vec3(2.4)),step(vec3(.04045),rgb));
  linear *= max(vec3(0.),vec3(1.)+(accent-vec3(.8388,.0052,.0222))*glow);
  gl_FragColor=vec4(linear,1.);
}
`;

export const curtain = /* glsl */ `
uniform vec2 extent;
uniform float reach, frame;
uniform bool solid;
${GLSL_NOISE}
vec4 post(vec2 uv) {
  vec2 p=(vec2(uv.x,1.-uv.y)-.5)*extent+vec2(320.,180.);
  float rough = (fbm(p*.021,39u)-.5)*103. + (vnoise(p*.15,412u)-.5)*15.;
  float east = length((p-vec2(648.,179.))*vec2(.73,.89));
  float west = length((p-vec2(117.,367.))*vec2(.83,.85));
  float wake = length((p-vec2(306.,392.))*vec2(.93,1.)) + 16.;
  if(extent.x>extent.y) {
    if(reach>0.) {
      // 下沿中央烟带先向上扩散，左侧稍后才接上。
      wake-=22.*smoothstep(80.,145.,reach)*(1.-smoothstep(220.,315.,reach));
    } else {
      float late=smoothstep(140.,260.,-reach);
      east=length((p-vec2(628.,192.))*vec2(.78,1.02));
      west=length((p-vec2(175.,392.))*vec2(.89,.93));
      wake=length((p-vec2(316.,392.))*vec2(.91,1.03))+16.;
      west+=late*23.;
    }
  }
  float dist = min(min(east,west),wake)+rough;
  float coverage = 1.-smoothstep(abs(reach)-36.,abs(reach)+39.,dist);
  if(reach<0.) coverage=1.-coverage;
  if(extent.x>extent.y && reach<0.) {
    // 退场最后几帧仅上沿和左边仍有薄雾，已擦掉的中央保持透明。
    float edge=min(p.x,p.y)+rough*.36;
    float tail=(1.-smoothstep(0.,58.,edge))*smoothstep(184.,189.,frame);
    coverage=max(coverage,.5*tail)*(1.-smoothstep(189.,192.,frame));
  }
  vec4 scene = texture(sceneColor,uv)*coverage;
  return solid ? scene + vec4(.008,.004,.006,1.)*(1.-scene.a) : scene;
}
`;
