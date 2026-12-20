import { GLSL_NOISE } from '../../_lib/src/shader-kit';
import type { Drawing, Node } from './drawing';
import { phase } from './motion';

// 摄像机向前推进时近处云块比地平线附近的云走得快。
// 位置指云团左上角，尺寸以近端方格计，形状是每一行的起点与长度。
const CLOUDS = [
  [[0, 1], [0, 3]],
  [[1, 2], [0, 5], [3, 1]],
  [[0, 2], [2, 2]],
  [[3, 2], [2, 2], [1, 1], [0, 1]],
  [[0, 2], [1, 2], [3, 1], [4, 2]],
  [[1, 1], [0, 4], [1, 2]],
] as const;

const OPENING = [
  [63, 15, 16, 0], [148, 1, 15, 1], [140, 62, 13, 2], [188, 61, 10, 3], [257, 68, 14, 1],
  [355, 32, 11, 5], [400, 36, 14, 4], [492, 13, 18, 5], [577, -4, 22, 0],
  [208, 94, 11, 2], [322, 114, 7, 0], [404, 104, 9, 1], [443, 87, 11, 4],
] as const;
const SUNSET = [
  [62, 30, 14, 3], [95, 6, 10, 0], [63, 57, 12, 3], [126, 24, 8, 3],
  [20, 128, 11, 0], [72, 152, 8, 4], [411, 84, 9, 3], [521, 151, 12, 1], [602, 72, 11, 3],
] as const;

function clouds(d: Drawing, parent: Node, scene: number) {
  const { ctx, keep } = d;
  const { THREE } = ctx;
  const random = ctx.random(`clouds-${scene}`);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const weights: number[] = [];
  function patch(x: number, y: number, size: number, kind: number) {
    const slope = (scene === 0 ? 0.10 : -0.07) + (x - 320) / 2400;
    const depth = Math.max(0.08, 1 - y / 310);
    const shift = scene === 0 ? (x - 220) / 485 : (x - 385) / 510;
    const height = size * (0.27 + depth * 0.38);
    const brightness = random.range(.94, 1.04);
    const hue = scene === 0 ? [211, 193, 204] : scene === 1 ? [241, 210, 165] : [228, 182, 155];
    for (const [j, [left, width]] of CLOUDS[kind]!.entries()) {
      const base = positions.length / 3;
      for (const [u, v] of [[left, j], [left, j + 1], [left + width, j + 1], [left + width, j]] as const) {
        positions.push(x + u * size - v * size * shift, -(y + v * height + u * slope * size), 0);
        colors.push(...hue.map(channel => channel * brightness * (v === j ? 1 : 1.035)));
        weights.push(depth);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  for (const [x, y, size, kind] of scene === 0 ? OPENING : scene === 2 ? SUNSET : []) patch(x, y, size, kind);
  const total = [147, 96, 77][scene]!;
  for (let i = 0; i < total; i++) {
    const y = random.range([98, -25, 65][scene]!, [287, 122, 310][scene]!);
    const x = random.range(-52, 672);
    const size = random.range(4, 8) * (1.66 - y / 310);
    patch(x, y, size, random.int(0, CLOUDS.length - 1));
  }
  const geometry = keep(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('tone', new THREE.BufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('depthWeight', new THREE.BufferAttribute(new Float32Array(weights), 1));
  geometry.setIndex(indices);
  const travel = { value: 0 };
  const material = keep(new THREE.ShaderMaterial({
    uniforms: { travel, opacity: { value: [0.94, 0.87, 0.82][scene] } },
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec3 tone;
      attribute float depthWeight;
      uniform float travel,opacity;
      varying vec4 tint;
      void main(){
        vec3 spot=position;
        spot.xy += travel*vec2((spot.x-210.)*.14, -28.)*depthWeight;
        vec3 c=tone/255.;
        tint=vec4(pow((c+.055)/1.055,vec3(2.4)),opacity*smoothstep(.02,.6,depthWeight));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(spot,1.);
      }`,
    fragmentShader: 'varying vec4 tint; void main(){gl_FragColor=tint;}',
  }));
  const object = new THREE.Mesh(geometry, material);
  object.renderOrder = -70;
  object.position.z = -220;
  parent.add(object);
  return (f: number) => {
    object.visible = scene === 0 ? f < 142 : scene === 1 ? f >= 142 && f < 235 : f >= 235;
    travel.value = scene === 0 ? phase(f, 0, 142) * 1.5 : scene === 1 ? phase(f, 142, 235) : -0.45 * phase(f, 235, 348);
  };
}

export function sky(d: Drawing, parent: Node) {
  const frame = { value: 0 };
  const layer = d.plane(parent, 640, 360, SKY, { frame }, -80, -290);
  layer.position.set(320, -180, -290);
  const drift = [0, 1, 2].map(i => clouds(d, parent, i));
  return (f: number) => {
    frame.value = f;
    for (const move of drift) move(f);
  };
}

const SKY = GLSL_NOISE + /* glsl */ `
  uniform float frame;
  vec3 blueSky(vec2 uv) {
    float y=uv.y-.042*smoothstep(0.,140.,frame);
    vec3 upper=mix(vec3(4.,60.,237.),vec3(76.,110.,242.),smoothstep(-.04,.27,y));
    float core=exp(-pow(abs(uv.x-.405)*3.,2.));
    upper+=vec3(9.,14.,-30.)*core*(1.-smoothstep(.0,.26,y));
    float side=smoothstep(.19,.54,abs(uv.x-.393));
    vec3 rim=mix(vec3(0.,55.,239.),vec3(42.,197.,222.),smoothstep(.02,.50,y+.15*uv.x));
    upper=mix(upper,rim,side);
    vec3 middle=mix(upper,vec3(78.,199.,224.),smoothstep(.24,.57,y));
    middle.r-=28.*(1.-smoothstep(.0,.38,uv.x))*smoothstep(.34,.56,y);
    float sun=smoothstep(.25,1.,uv.x)*smoothstep(.65,1.,y);
    vec3 haze=mix(vec3(211.,213.,212.),vec3(238.,225.,155.),sun);
    return mix(middle,haze,smoothstep(.59,.99,y+.12*uv.x*uv.x));
  }
  // 远景雾层、树线、山脚和环形河岸。前景台阶与樱树由真实方块模型承接。
  vec3 valley(vec2 uv) {
    vec2 p0=uv*vec2(640.,360.);
    p0.x+=.19*(frame-142.);
    vec3 c=mix(vec3(65.,186.,219.),vec3(221.,201.,193.),smoothstep(.01,.43,uv.y));
    float ridge=139.-36.*abs(2.*uv.x-1.)+12.*sin(uv.x*15.)-27.*fbm(vec2(p0.x*.023,3.),170u);
    float rock=fbm(p0*vec2(.053,.031),1u);
    float trees=fbm(p0*vec2(.15,.05),88u);
    float speck=rand2(ivec2(floor(p0/1.6)),3u);
    float fog=smoothstep(-28.,-1.,ridge-p0.y);
    if(p0.y+13.*trees>ridge) {
      c=mix(vec3(38.,55.,37.),vec3(175.,144.,99.),rock*trees*1.5);
      c=mix(c,vec3(178.,172.,150.),.34*fog);
    }
    float field=smoothstep(124.,197.,p0.y+32.*rock);
    vec3 meadow=mix(vec3(17.,43.,12.),vec3(130.,164.,27.),clamp(rock*1.55+trees*.73+speck*.21-.56,0.,1.));
    meadow=mix(meadow,vec3(159.,104.,49.),smoothstep(.59,.73,trees));
    c=mix(c,meadow,field);
    vec2 gap=(p0-vec2(336.,207.))/vec2(327.,82.);
    float radius=length(gap)+.021*(rock-.45);
    if(radius<1.05){
      vec3 rim=mix(vec3(27.,44.,14.),vec3(173.,135.,28.),.28*rock+.67*rand1(int(floor(p0.x/6.)),2u));
      float under=smoothstep(.97,1.05,radius);
      c=mix(c,rim,(1.-under)*.88);
      if(radius<.98) c=meadow*1.05;
      if(abs(radius-.89)<.041 || abs(radius-.48)<.11 || abs(gap.x)<.046)
        c=mix(vec3(53.,78.,89.),vec3(157.,162.,151.),.6*rock+.42*speck);
    }
    return c;
  }
  vec3 dusk(vec2 uv) {
    float y=uv.y+.046*(1.-uv.x)+.09*smoothstep(306.,346.,frame);
    vec3 c=mix(vec3(121.,183.,245.),vec3(148.,217.,237.),smoothstep(-.04,.32,y));
    c=mix(c,vec3(216.,216.,221.),smoothstep(.39,.76,y));
    c=mix(c,vec3(237.,219.,204.),smoothstep(.65,.99,y));
    c+=vec3(13.,4.,-5.)*exp(-6.*length(uv-vec2(.32,.9)));
    float grass=fbm(p*vec2(.21,.08),71u);
    if(p.y>348.-11.*grass) c=mix(vec3(10.,30.,18.),vec3(143.,163.,26.),grass);
    return c;
  }
  void main(){
    vec2 uv=p/extent;
    vec3 c;
    if(frame<142.) c=blueSky(uv);
    else if(frame<235.) c=mix(blueSky(uv),valley(uv),smoothstep(141.,143.,frame));
    else c=dusk(uv);
    gl_FragColor=vec4(lin(c),1.);
  }
`;
