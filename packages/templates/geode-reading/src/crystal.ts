import type { SetupContext } from '@allay/template-sdk';
import { HALO, VERTEX } from './cave';
import { lerpKeys } from '../../_lib/src/ref-track';
import { clamp, smooth } from './layout';

// 每块晶面都是有背面和侧壁的三棱柱。片心和角速度随顶点一起上传，倒放也从初态算。
const PRISM = /* glsl */ `
attribute vec2 center;
attribute vec3 spin;
uniform float elapsed;
varying vec2 tile;
varying float shade;
void main(){
  vec3 p=position-vec3(center,0.);
  float t=max(0.,elapsed+spin.x*.085);
  vec3 axis=normalize(spin+vec3(.01,.03,.02));
  float angle=t*(2.5+3.*spin.z);
  float c=cos(angle),s=sin(angle);
  vec3 r=p*c+cross(axis,p)*s+axis*dot(axis,p)*(1.-c);
  vec3 n=normal*c+cross(axis,normal)*s+axis*dot(axis,normal)*(1.-c);
  // 裂开时向各自片心收缩，片间透出洞窟暗色，随后碎片继续飞散。
  float opening=smoothstep(0.,.085,t);
  float gap=opening*mix(.155,.082,smoothstep(.13,.41,t));
  vec3 v=r*(1.-gap)*(1.-smoothstep(.26,1.,t))+vec3(center,0.);
  v.xy+=t*(center*.49+spin.xy*.34);
  v.y+=.23*t-.72*t*t;
  v.z+=spin.z*t*.34;
  // 刚断开的侧壁被相邻晶片遮光，飞离后恢复环境反光。用旋转前的法线区分断面。
  float wall=(1.-abs(normal.z))*opening*(1.-smoothstep(.12,.32,t));
  float facing=max(0.,dot(n,normalize(vec3(-.26,.3,1.))));
  // 刚开裂时内光透过正面，侧壁保持暗色。离散后只让朝光的切面保留尖锐高光。
  float scatter=smoothstep(.26,.48,t);
  // 飞散时，高光沿切面的一角逐渐收尖。片心和顶点都在局部空间，转动不会打乱光斑。
  float tip=smoothstep(-.012,.078,dot(p.xy,vec2(-.6,.8)));
  float glint=scatter*(.075*pow(facing,8.)+2.8*pow(tip,7.)*pow(facing,36.));
  shade=(.42+.58*facing+glint)*(1.-.94*smoothstep(.09,.605,t))*(1.-.85*wall);
  float pulse=smoothstep(-.05,.04,elapsed)*(1.-smoothstep(.08,.25,elapsed));
  shade*=1.+.38*pulse*abs(normal.z);
  tile=position.xy+.5;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);
}`;
const FACET = /* glsl */ `
varying vec2 tile;
varying float shade;
uniform vec3 dark,bright;
uniform float seam;
void main(){
  vec2 t=floor(clamp(tile,0.,.99999)*16.);
  float rim=min(min(t.x,t.y),min(15.-max(t.x,t.y),7.-abs(t.x-t.y)));
  float light=clamp((t.y+.32*t.x-4.)/14.,0.,1.);
  vec3 c=mix(dark,bright,light);
  if(rim<.5)c*=.18;
  else if(rim<1.5)c*=.69;
  float cut=abs(t.x-t.y);
  // 青晶的反射保留青色。其他晶体仍用白色反光。
  float cyan=bright.g*bright.b*(1.-bright.r);
  vec3 reflection=mix(vec3(1.),vec3(.055,1.,1.),cyan);
  // 裂缝附近的内光主要照亮青晶暗部，不抹掉侧壁和正面之间的明暗差。
  c.gb+=cyan*vec2(.055,.119)*(1.-light)*smoothstep(.15,.6,rim);
  if((cut==3.&&min(t.x,t.y)>=3.&&max(t.x,t.y)<=12.)||
    (max(t.x,t.y)==12.&&min(t.x,t.y)>=9.)||
    (min(t.x,t.y)==3.&&max(t.x,t.y)<=6.))c=mix(c,reflection,.08+.33*light*light);
  if((t.x==t.y&&(t.x==1.||t.x==14.))||(t.y==7.&&t.x<=2.)||(t.x==8.&&t.y>=13.))c=mix(c,reflection,.12+.49*light);
  if(abs(tile.x-.5)<.006)c=mix(c,vec3(1.,.78,1.),seam);
  gl_FragColor=vec4(c*shade,1.);
  #include <colorspace_fragment>
}`;

// 主晶体正面保持方格比例，背面沿右下方错开一格。两者之间仍用三棱柱的实体侧壁连接。
const GEM_VERTEX = /* glsl */ `
varying vec2 tile;
varying float side;
void main(){
  vec3 p=position;
  p.xy+=vec2(1.,-1.)*(.046-p.z)*.66;
  tile=position.xy+.5;
  side=1.-abs(normal.z);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;

// 亮面分三段，右侧斜面压暗。外圈和内圈互相错开，高光止于边框以内。
const GEM_FACE = /* glsl */ `
varying vec2 tile;
varying float side;
vec3 face(vec2 t){
  float x=t.x,y=t.y,d=abs(x-y);
  float rim=min(min(x,y),min(15.-max(x,y),7.-d));
  if(rim<.5){
    float light=smoothstep(0.,15.,y);
    float right=smoothstep(10.,15.,x);
    float blue=.29+.29*(1.-smoothstep(0.,11.,abs(y-9.)));
    return vec3(.053+.15*light*(1.-.73*right),.003+.002*right,mix(blue,.39,right));
  }
  float l=smoothstep(1.,13.,y);
  float center=1.-smoothstep(1.,6.,d);
  float r=.145+.245*l+.47*center*smoothstep(2.,11.,y);
  r+=.28*smoothstep(11.,14.,y)*(1.-smoothstep(10.,14.,x));
  // 主晶左肩接近内光，右上角的暗面一直延伸至最亮的对角格旁边。
  r+=.16*smoothstep(3.,6.,y-x)*smoothstep(8.,12.,y);
  if(x-y>=4.) r*=.85;
  if(x>=13. && y<=13.) r*=mix(.76,.47,smoothstep(8.,13.,y));
  if(y==13. && x==14.) r=.305;
  vec3 c=vec3(min(.83,r),.002*smoothstep(10.,14.,y),.90+.035*l);
  bool inner=(d==3. && min(x,y)>=3. && max(x,y)<=12.) ||
    (max(x,y)==12. && min(x,y)>=9.) || (min(x,y)==3. && max(x,y)<=6.);
  bool outer=(x==y && (x<=2. || x>=13.)) || (y==7. && x<=2.) || (x==7. && y<=2.) ||
    (x==8. && y>=13.) || (y==8. && x>=13.);
  if(inner || outer){
    float flank=smoothstep(3.,6.,d);
    float red=mix(.30,.78,smoothstep(2.,10.,y))-.12*flank;
    vec3 stripe=vec3(red,y<7. ? .011 : .029,.92);
    if(x==3. && y==6.) stripe=vec3(.66,.072,1.);
    if(y>=11.) stripe=vec3(.93,.31+.16*(x==12.?1.:0.),.96);
    c=stripe;
  }
  return c;
}
void main(){
  vec2 v=clamp(tile*16.,.12,15.88);
  vec2 cell=floor(v-.1),u=smoothstep(vec2(.8),vec2(1.),fract(v-.1));
  vec3 color=face(cell);
  if(u.x>0.) color=mix(color,face(cell+vec2(1.,0.)),u.x);
  if(u.y>0.) color=mix(color,mix(face(cell+vec2(0.,1.)),face(cell+1.),u.x),u.y);
  // 背面从底部的深紫过渡到右上方的反光，保留侧壁相对正面的明暗台阶。
  float bounce=smoothstep(.02,.86,tile.y);
  vec3 wall=mix(vec3(.022,.001,.155),vec3(.045,.0014,.17),bounce);
  wall.r+=.012*smoothstep(.84,1.,tile.y);
  gl_FragColor=vec4(mix(color,wall,side),1.);
  #include <colorspace_fragment>
}`;

type Point = readonly [number, number];
export const SATELLITES = [
  { x: 1045, y: 342, angle: .09, dark: '#625889', bright: '#FFFFFF' },
  { x: 218, y: 337, angle: .64, dark: '#50000C', bright: '#FF0712' },
  { x: 1105, y: 344, angle: -.17, dark: '#718200', bright: '#FCFF19' },
  { x: 267, y: 355, angle: 1.36, dark: '#6E003D', bright: '#FF009E' },
  { x: 981, y: 350, angle: -.12, dark: '#009CE0', bright: '#0BFFFF' },
  { x: 408, y: 375, angle: 1.65, dark: '#AE2100', bright: '#FFCC16' },
  { x: 645, y: 235, angle: -.52, dark: '#056344', bright: '#34FF13' },
] as const;

export function crystalFactory(ctx: SetupContext, keep: <T extends { dispose(): void }>(v: T) => T) {
  const { THREE } = ctx;
  const rng = ctx.random(`facets-${ctx.params.seed}`);
  const signed = () => 2 * rng.next() - 1;
  function shell(count: number, side: number, depth: number) {
    const pos: number[] = [], centers: number[] = [], spins: number[] = [];
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < count && y < count && Math.abs(x - y) < count / 2;
    const nodes = Array.from({ length: count + 1 }, (_, y) => Array.from({ length: count + 1 }, (_, x): Point => {
      const inner = side === 0 && inside(x, y) && inside(x - 1, y) && inside(x, y - 1) && inside(x - 1, y - 1);
      const jitter = inner ? .32 : 0;
      return [(x + jitter * signed()) / count - .5, (y + jitter * signed()) / count - .5];
    }));
    function prism(a: Point, b: Point, c: Point) {
      const points = [a, b, c];
      const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3;
      const velocity = [signed(), signed(), signed()];
      function vertex(i: number) {
        const v = points[i % 3]!;
        pos.push(...v, i < 3 ? depth : -depth);
        centers.push(x, y);
        spins.push(...velocity);
      }
      for (const i of [0, 1, 2, 5, 4, 3, 0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5, 2, 5, 0, 0, 5, 3]) vertex(i);
    }
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
      if (!inside(x, y) || side * (x + .5 - count / 2) < 0) continue;
      const a = nodes[y]![x]!, b = nodes[y]![x + 1]!, c = nodes[y + 1]![x + 1]!, d = nodes[y + 1]![x]!;
      if (rng.next() < .5) { prism(a, b, c); prism(c, d, a); }
      else { prism(b, c, d); prism(d, a, b); }
    }
    const geo = keep(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('center', new THREE.BufferAttribute(new Float32Array(centers), 2));
    geo.setAttribute('spin', new THREE.BufferAttribute(new Float32Array(spins), 3));
    geo.computeVertexNormals();
    return geo;
  }
  const glowPlane = keep(new THREE.PlaneGeometry(2, 2));
  return function make(dark: string, bright: string, side = 0, kind: 'reading' | 'satellite' | 'main' = 'reading') {
    const main = kind === 'main', satellite = kind === 'satellite';
    const group = new THREE.Group();
    const elapsed = { value: -1 }, seam = { value: 0 }, power = { value: main ? .16 : .085 };
    const uniforms = { dark: { value: new THREE.Color(dark) }, bright: { value: new THREE.Color(bright) }, elapsed, seam };
    const material = keep(new THREE.ShaderMaterial({ uniforms,
      vertexShader: main ? GEM_VERTEX : PRISM, fragmentShader: main ? GEM_FACE : FACET,
    }));
    const solid = new THREE.Mesh(shell(satellite ? 8 : 16, side, satellite ? .019 : .046), material);
    solid.frustumCulled = false;
    group.add(solid);
    const halo = new THREE.Mesh(glowPlane, keep(new THREE.ShaderMaterial({
      uniforms: { color: uniforms.bright, power }, vertexShader: VERTEX, fragmentShader: HALO,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    halo.position.z = -.09;
    halo.renderOrder = -40;
    group.add(halo);
    return { group, seam, power, fracture(age: number) {
      elapsed.value = age / 24;
      power.value = .17 * (1 - smooth(age, 0, 10));
      group.visible = age < 27;
    } };
  };
}

// 碎裂由外缘向内扩展，脆裂声在开裂后到达峰值。第 58 帧青晶已有缝隙，轮廓仍连在一起。
export function fractureAge(f: number, i: number, hit: number) {
  // 绿晶先急裂再悬停，f77 和 f78 最大连通亮面骤降，到 f97 才进入衰减尾段。
  if (i === 6) return lerpKeys([[-45, -45], [-2, -1], [0, 1.9], [1, 3.6], [3, 6.7],
    [6, 8.6], [13, 9.4], [18, 10.4], [20, 12], [25, 17], [35, 27]], f - hit);
  if (i === 5) return lerpKeys([[-35, -35], [-3, -1], [0, 2], [2, 5], [6, 9], [14, 13], [28, 27]], f - hit);
  return f - hit + [0, 1, 3, 4, 3.35][i]!;
}

export function satelliteAt(f: number, i: number, hit: number) {
  const { x, y, angle } = SATELLITES[i]!;
  // 原片的下一颗在前一颗碎裂前就从主晶体后方探出，绿晶从上方移向左侧。
  const lead = [32, 32, 41, 39, 42, 30, 37][i]!;
  const progress = smooth(f, hit - lead, hit - 10);
  const u = .23 + .77 * progress;
  const drift = smooth(f, hit - 15, hit + 7);
  const top = i === 6;
  return {
    x: top ? lerpKeys([[40, 650], [58, 679], [71, 632], [77, 605], [82, 576], [90, 530], [97, 491], [108, 441]], f) : 625 + (x - 625) * u - (i === 5 ? 101 * drift : 0)
      + (i === 1 ? 219 * (1 - smooth(f, 12, 30)) : i === 3 ? 136 * (1 - smooth(f, 31, 51)) : 0),
    y: top ? 388 - 191 * smooth(f, 42, 59) - 39 * drift : 388 + (y - 388) * u - 18 * Math.sin(Math.PI * progress),
    size: (top ? 318 : i === 5 ? 277 : 305) * clamp((f - hit + lead) / 13),
    angle: top ? -.49 - .03 * drift : angle * u,
  };
}
