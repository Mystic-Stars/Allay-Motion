import type { SetupContext } from '@allay/template-sdk';
import type { showcase } from '../../_lib/src/showcase';

// 单个几何体。沿局部 y 轴从握柄排到晶尖，各截面的前后面有独立色阶，侧转时露出金色厚边。
export function crystal(ctx: SetupContext, s: ReturnType<typeof showcase>, frame: { value: number }) {
  const { THREE } = ctx;
  const pos: number[] = [], rgb: number[] = [];
  const color = new THREE.Color();
  type Point = [number, number, number];
  function face(a: Point, b: Point, c: Point, d: Point, hex: number) {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    color.set(hex);
    for (let i = 0; i < 6; i++) rgb.push(color.r, color.g, color.b);
  }
  function band(x: number, y: number, top: number, w: number, end: number, z: number, paint: number[]) {
    const l = x - w, r = x + w, a = x - end, b = x + end;
    const edges = [0, 0.2, 0.48, 0.78, 1];
    for (let i = 0; i < 4; i++) {
      const u = edges[i]!, v = edges[i + 1]!;
      face([l + 2 * w * u, y, z], [l + 2 * w * v, y, z], [a + 2 * end * v, top, z], [a + 2 * end * u, top, z], paint[i]!);
    }
    face([l, y, -12], [r, y, -12], [b, top, -12], [a, top, -12], 0xa86b09);
    face([r, y, z], [r, y, -12], [b, top, -12], [b, top, z], 0xb47709);
    face([l, y, z], [a, top, z], [a, top, -12], [l, y, -12], 0x935509);
    face([a, top, z], [b, top, z], [b, top, -12], [a, top, -12], 0xe2a431);
    face([l, y, z], [r, y, z], [r, y, -12], [l, y, -12], 0x84490a);
  }
  const brass = [0xc77a21, 0xffbf39, 0xfde357, 0xe69d28];
  const steel = [0x525366, 0x898995, 0xc6c6c4, 0x707076];
  const violet = [0x682170, 0x9a3a9f, 0xb83eb6, 0x773680];
  band(0, -142, -131, 3, 10, 7, violet);
  band(0, -132, -48, 9, 9, 8, [0x613c4c, 0xab645b, 0xd38a6d, 0x965455]);
  band(0, -130, -123, 11, 11, 10, brass);
  band(0, -106, -91, 11, 11, 11, brass);
  band(0, -63, -7, 9, 9, 9, steel);
  band(0, -54, -47, 6, 6, 10, [0x444156, 0x74818e, 0xadbdc1, 0x747982]);
  band(0, -36, -29, 12, 12, 12, brass);
  band(0, -16, 8, 10, 37, 10, brass);
  band(0, 8, 26, 37, 37, 10, brass);
  band(0, 26, 51, 37, 10, 10, brass);
  band(0, 45, 59, 11, 23, 10, brass);
  band(0, 59, 113, 18, 20, 10, violet);
  band(0, 113, 139, 20, 2, 10, [0x813185, 0xc949c0, 0xf777de, 0xc85fc9]);
  band(0, 49, 59, 21, 23, 12, brass);
  for (const sign of [-1, 1]) band(sign * 16, 55, 70, 4, 4, 13, brass);
  function facet(x: number, y: number, w: number, h: number, z: number, c: number) {
    face([x - w, y, z], [x, y - h, z], [x + w, y, z], [x, y + h, z], c);
  }
  facet(-1, 115, 12, 17, 11, 0xe03cdb);
  facet(-1, 115, 5, 7, 12, 0xff80e1);
  facet(-2, 16, 31, 34, 13, 0x626171);
  facet(-2, 16, 26, 30, 14, 0xb5b7af);
  facet(-2, 16, 20, 25, 15, 0x767480);
  facet(-2, 16, 14, 18, 16, 0xa547a4);
  facet(-2, 16, 9, 12, 17, 0xf07be6);
  facet(21, 7, 15, 16, 14, 0xffee60);
  const geometry = s.keep(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rgb), 3));
  const material = s.keep(new THREE.ShaderMaterial({
    vertexColors: true, side: THREE.DoubleSide, uniforms: { frame },
    vertexShader: `varying vec3 tint; varying vec3 local;
      void main(){tint=color;local=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 tint; varying vec3 local; uniform float frame;
      void main(){
        float gap=abs(local.y+.48*local.x-(frame-63.)*27.);
        float flash=(1.-smoothstep(45.,87.,gap))*.91;
        float grain=fract(sin(dot(floor(local.xy/6.),vec2(47.4,13.3)))*874.3);
        vec3 c=tint*(.84+.19*grain);
        gl_FragColor=vec4(mix(c,vec3(.96,.94,.95),flash),1.);
        #include <colorspace_fragment>
      }`,
  }));
  return new THREE.Mesh(geometry, material);
}

// 两枚能力记号在局部菱形内用方格构造，分别表现回旋箭头与向下的冰晶。
export const SIGIL = /* glsl */ `
  varying vec2 screen; uniform float side;
  void main(){
    vec2 p=floor((screen-.5)*20.)+.5;
    if(abs(p.x)+abs(p.y)>10.)discard;
    float grain=fract(sin(dot(p,vec2(6.8,5.6)))*176.6);
    vec3 c;
    if(side<.5){
      c=mix(vec3(.04,.0,.09),vec3(.64,.01,.65),grain*max(.0,1.-length(p)*.072));
      float arc=abs(p.x+p.y+3.);
      if((arc<2.&&p.x<1.)||(p.x< -2.&&p.x> -8.&&p.y<4.&&p.y> -2.&&p.x-p.y< -5.))c=vec3(1.,.96,1.);
      if(abs(p.x-p.y-2.)<1.5&&p.y<1.)c=vec3(.98,.37,.98);
    }else{
      c=vec3(.0,.025,.085)+vec3(.0,.15,.29)*grain;
      float x=abs(p.x);
      if(x<2.||x+abs(p.y-3.)<5.)c=vec3(.0,.68,.96);
      if(x<1.||abs(p.y-2.)<1.&&x<5.)c=vec3(.77,.94,1.);
      if(x>2.&&x<4.&&p.y<0.)c=vec3(.1,.38,.9);
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;
