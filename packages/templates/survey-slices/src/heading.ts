// 五层方头展示字。每行按从左到右的笔画宽度拆分，可由标题和小标题共用。
import type { SetupContext } from '@allay/template-sdk';
import { VERTEX } from '../../_lib/src/shader-kit';
import { lerpKeys } from '../../_lib/src/ref-track';

const glyphs: Record<string, readonly number[]> = {
  S: [31, 24, 31, 3, 31], T: [31, 14, 14, 14, 14], R: [31, 27, 30, 27, 27],
  O: [31, 27, 27, 27, 31], N: [51, 59, 63, 55, 51], G: [31, 24, 27, 27, 31],
  H: [27, 27, 31, 27, 27], L: [24, 24, 24, 24, 30], D: [30, 27, 27, 27, 30],
  U: [27, 27, 27, 27, 31], C: [31, 24, 24, 24, 31], E: [31, 24, 30, 24, 31]
};

// 逐行比较相邻帧中蓝通道在 x110–314 的位移。起始行按 640×360 画面计。
const upper = [4, 4, -3, -5, -5, -4, -2, -1, 0, -1, -3, -2, 0, 1, 2, 2];
const lower = [2, 0, -5, -4, 0, 1, 1, 0, -1, 0, 2, 4, 5];
const bands: Record<number, [number, number[]]> = {
  40: [56, upper], 62: [56, upper], 63: [79, lower],
  66: [66, [-3, -2, 1, 2, 2, 0, -1, 0, 1, 1, 0, -3, -3]],
  94: [79, lower], 95: [55, upper], 122: [55, upper],
  139: [74, [2, 2, 0, -4, -1, 2, -2, -5, -2]], 149: [89, [2, 5, 5, 0, 1, 4, 4, 2]],
  263: [63, [-2, -3, -3, 0, 2, 3, 3, 1, -1, 1, 2, 3, 2, -4, -4]],
  281: [55, [3, 1, -4, -4, -3, -3, -3, -3, -2, -3, -3, 0, 3]],
  282: [78, [3, 0, -5, -4, -1, -1, -1, -1, -1, 0, 1, 4, 6, 2, 1, 3]],
  286: [76, [-4, -3, 3, 1, -5, -4, -1, -1, -1, -1, -1, 0, 1, 4, 6]],
  287: [93, [3, 4, 2]]
};

export function titlePose(f: number) {
  const band = bands[Math.round(f)];
  const progress = lerpKeys([[19, 0], [30, .15], [55, .41], [80, .52], [108, .68], [172, .82], [210, .88], [280, .94], [355, 1]], f);
  return {
    x: 35.5 - 6.5 * progress, y: 56.9 - 2.45 * progress,
    width: 297 + 24 * progress,
    start: band?.[0] ?? 0, offsets: band?.[1] ?? []
  };
}

const fragment = `
varying vec2 vUv;
uniform sampler2D letters;
uniform float start, offsets[16], top, width, height, depth;
float glyph(vec2 p){
  p.x-=.155*(height-p.y);
  vec2 uv=p/vec2(width,height);
  if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>=1.)return 0.;
  float spread=(width>130.?.39:.16)/width;
  return max(texture2D(letters,uv-vec2(spread,0.)).r,texture2D(letters,uv+vec2(spread,0.)).r);
}
void main(){
  vec2 p=vec2(vUv.x,1.-vUv.y)*vec2(width+32.,height+16.)-vec2(14.,4.);
  int row=int(floor(p.y+top-start));
  if(row>=0 && row<16)p.x-=offsets[row];
  float front=glyph(p);
  if(front<.5){
    float side=0.;
    for(int i=1;i<=6;i++)side=max(side,glyph(p+vec2(.89,-1.)*depth*float(i)/6.));
    if(side<.5)discard;
  }
  gl_FragColor=vec4(mix(vec3(.001,.003,.001),vec3(.98),front),1.);
  #include <colorspace_fragment>
}`;

export function displayHeading(ctx: SetupContext, text: string, small: boolean) {
  const chars = [...text];
  if (!chars.length || !chars.every(c => glyphs[c])) return null;
  const { THREE } = ctx;
  const count = chars.reduce((sum, c) => sum + (c === 'N' ? 15 : c === 'L' ? 11 : 13), -3);
  const pixels = new Uint8Array(count * 10);
  let x = 0;
  for (const c of chars) {
    const columns = c === 'N' ? 6 : c === 'L' ? 4 : 5;
    for (let y = 0; y < 10; y++) {
      if (c === 'T' && y >= 2) {
        pixels.fill(255, y * count + x + 3, y * count + x + 7);
        continue;
      }
      const bits = c === 'D' && (y === 1 || y === 8) ? 31 : c === 'R' && y === 5 ? 31 : glyphs[c]![y >> 1]!;
      for (let u = 0; u < columns; u++) {
        const bit = c === 'L' ? 4 - u : columns - 1 - u;
        if ((bits & (1 << bit)) === 0) continue;
        const i = y * count + x + 2 * u;
        pixels[i] = pixels[i + 1] = 255;
      }
    }
    x += 2 * columns + 3;
  }
  const letters = new THREE.DataTexture(pixels, count, 10, THREE.RedFormat);
  letters.needsUpdate = true;
  const offsets = new Float32Array(16);
  const width = { value: 0 }, top = { value: 0 }, start = { value: 0 };
  const h = small ? 12 : 40;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: fragment,
    uniforms: {
      letters: { value: letters }, offsets: { value: offsets }, start, top, width,
      height: { value: h }, depth: { value: small ? 2.6 : 5.6 }
    }
  });
  const geometry = new THREE.PlaneGeometry(1, 1);
  const object = new THREE.Mesh(geometry, material);
  return {
    object,
    update(f: number) {
      const p = titlePose(f);
      width.value = Math.min(count * (small ? .87 : 2.6), small ? 83 + (p.width - 297) * .58 : p.width);
      top.value = small ? p.y - 20.2 : p.y;
      start.value = p.start;
      offsets.fill(0);
      offsets.set(p.offsets);
      object.scale.set(width.value + 32, h + 16, 1);
      object.position.set(p.x + (small ? 4 : 0) + width.value / 2 + 2 - 320, 180 - top.value - h / 2 - 4, 205);
    },
    dispose() { geometry.dispose(); material.dispose(); letters.dispose(); }
  };
}
