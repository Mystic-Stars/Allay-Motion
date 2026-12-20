import type { SetupContext } from '@allay/template-sdk';
import { fontOf, str } from '../../_lib/src/gui-kit';
import type { showcase } from '../../_lib/src/showcase';
import { neonAt } from './layout';

type Scene = ReturnType<typeof showcase>;
// 对运行时字形的边界做两遍距离变换。纹理记录到轮廓的距离，笔画内部和外部共用同一衰减。
export function outlineDistance(data: Uint8Array, width: number, height: number, dx: number, dy: number) {
  const w = width + 2, h = height + 2;
  const d = new Float32Array(w * h).fill(128);
  const ink = (x: number, y: number) => x > 0 && y > 0 && x <= width && y <= height && !!data[(y - 1) * width + x - 1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, face = ink(x, y);
    if (face !== ink(x + 1, y) || face !== ink(x - 1, y)) d[k] = dx / 2;
    if (face !== ink(x, y + 1) || face !== ink(x, y - 1)) d[k] = Math.min(d[k]!, dy / 2);
  }
  for (const dir of [1, -1]) for (let j = 0; j < d.length; j++) {
    const i = dir === 1 ? j : d.length - j - 1;
    const edge = i % w === (dir === 1 ? 0 : w - 1);
    d[i] = Math.min(d[i]!, edge ? 128 : d[i - dir]! + dx, (d[i - dir * w] ?? 128) + dy);
  }
  return Uint8Array.from(d, v => Math.min(255, Math.round(v * 8)));
}

const NEON = /* glsl */ `
varying vec2 screen;
uniform vec2 size;
uniform sampler2D glyph;
uniform float power;
void main(){
  vec2 p=(screen-.5)*(size+42.);
  vec2 uv=clamp(p/size+.5,0.,1.);
  float d=texture2D(glyph,uv).r*31.875+length(max(abs(p)-size*.5,vec2(0.)));
  // 在线性光里混合。距离贴图边界外的光晕要在面片边界前完全归零。
  float glow=(.056*exp(-d*.24)+.019*exp(-d*.095))*(1.-smoothstep(12.,20.,d));
  float a=.88*(1.-smoothstep(.25,.88,d))+glow;
  gl_FragColor=vec4(.91,.87,1.,clamp(a*power,0.,1.));
  #include <colorspace_fragment>
}`;
export function neon(ctx: SetupContext, s: Scene, parent: Scene['root'], key: string, y: number, width: number, height: number) {
  const font = fontOf(ctx.params.titleFont);
  const text = str(ctx.params[key], '').trim();
  const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text), part => part.segment);
  const group = s.group(0, y, -192, parent);
  const { THREE } = ctx;
  const gap = height * (key === 'label' ? .18 : .1);
  let cursor = 0;
  const letters = chars.map((ch, i) => {
    if (!ch.trim()) { cursor += height * .54; return null; }
    const b = ctx.text.rasterize({ text: ch, font: { ...font, shadow: false }, size: 1, cells: 2, align: 'center' });
    if (!b.width || !b.height) return null;
    const w = height * b.width / b.height;
    // 先放大每个采样格，细轮廓在字形交界处也能独立于字号保持约 1 像素宽。
    const nx = Math.ceil(w * 2), ny = Math.ceil(height * 2);
    const samples = Uint8Array.from({ length: nx * ny }, (_, k) => b.data[Math.floor(Math.floor(k / nx) * b.height / ny) * b.width + Math.floor((k % nx) * b.width / nx)]!);
    const data = outlineDistance(samples, nx, ny, w / nx, height / ny);
    const map = s.keep(new THREE.DataTexture(data, nx + 2, ny + 2, THREE.RedFormat));
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const power = { value: 0 };
    const mesh = s.plane(group, w + 43, height + 43, 0, NEON, { glyph: { value: map }, power, size: { value: new THREE.Vector2(w + 1, height + 1) } });
    const mid = cursor + w / 2;
    cursor += w + gap;
    return (frame: number) => {
      const p = neonAt(frame, key, i, chars.length);
      mesh.visible = p.power > 0;
      mesh.position.set(mid - (cursor - gap) / 2, p.lift, 0);
      mesh.rotation.z = p.angle;
      power.value = p.power * (key === 'name' || key === 'suffix' ? 1 - .72 * i / Math.max(1, chars.length - 1) : 1);
    };
  });
  group.scale.x = Math.min(1.36, width / Math.max(1, cursor - gap));
  return (frame: number) => { for (const draw of letters) draw?.(frame); };
}
