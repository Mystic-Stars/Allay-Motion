import type { FontStyle, SetupContext } from '@allay/template-sdk';
import type { showcase } from '../../_lib/src/showcase';

type Scene = ReturnType<typeof showcase>;
type Node = Scene['root'];
// 以大写高度 20 排版，笔尖沿折线移动，第三个坐标为笔触直径。
type Point = [number, number, number];
type Stroke = Point[];
const stem = (x: number, y = 0, end = 20): Stroke[] => [
  [[x, y + .6, 2.7], [x, end - .6, 2.7]],
  [[x - 3.2, y, .9], [x, y + .5, 1.5], [x + 3.2, y, .9]],
  [[x - 3.2, end, .9], [x, end - .5, 1.5], [x + 3.2, end, .9]],
];
const cap: Stroke = [[1, 0, 1], [14, 0, 1], [15, 3.4, 1]];
const cross: Stroke[] = [[[3, 10, 1], [12, 10, 1.4]], [[12, 7.5, .8], [12, 12.5, .8]]];
const serif: Record<string, Stroke[]> = {
  T: [...stem(8), [[0, 3.3, 1], [1, 0, 1.3], [15, 0, 1.3], [16, 3.3, 1]]],
  h: [...stem(2, -.5), [[2, 10, 1], [5, 7, 1], [8, 6.6, 1.2], [10, 8, 2], [10.6, 11, 2.5], [10.6, 19.5, 2.5]], [[8, 20, 1], [13.5, 20, 1]]],
  e: [[[1, 11, 1], [10, 11, 1.5], [9, 8, 2.4], [6, 6.7, 1], [3, 7.6, 1.5], [1, 10.3, 2.2], [.6, 14, 2.5], [1.7, 17.5, 2.6], [4, 19.5, 2], [8, 19.5, 1], [10.8, 17, .9]]],
  G: [[[17, 4.7, .9], [17, .1, .9], [16, 1.2, 1.7], [12, 0, 1.4], [8, 0, .9], [4, 2, 1.5], [1.5, 5.5, 2.5], [.8, 10, 3.1], [1.6, 15, 3], [5, 19, 1.7], [10, 20, 1], [16, 19.4, 1.3]], [[16, 19, 2.6], [16, 10, 2.6]], [[12, 9.5, 1], [19, 9.5, 1]]],
  E: [...stem(3), cap, ...cross, [[3, 20, 1], [14, 20, 1.3], [16, 16.6, 1]]],
  M: [...stem(20), [[0, 20, 1], [6, 20, 1]], [[3, 20, 1.1], [3, 0, 1.1], [4, 1, 2.7], [12, 18, 2.5], [20, 0, 1]], [[0, 0, 1], [4, 0, 1]]],
  S: [[[12, 4, 1], [12, 0, .8], [11, 1.4, 1.6], [8, 0, 1.2], [4, 0, 1.2], [1, 2.5, 1.7], [1, 5, 2.2], [3, 7, 2.9], [10.5, 11.5, 3], [13, 14.5, 2.4], [12, 18, 1.7], [9, 20, 1.2], [4, 20, 1], [1, 18.6, 2], [0, 16, 1], [0, 20, 1]]],
  A: [[[2, 20, 1.1], [10, 0, 1], [18, 19.5, 3]], [[5, 13, 1.1], [15, 13, 1.1]], [[0, 20, 1], [6, 20, 1]], [[14, 20, 1], [21, 20, 1]]],
  F: [...stem(3), cap, ...cross],
};
const positions = [327, 345, 360, 375, 381, 402, 421, 449, 455, 471, 486, 509, 526];
const script: Stroke[] = [
  [[0, 2, 1], [9, 7, 2], [2, 10, 1], [7, 4, 1.6], [13, 10, 1]],
  [[20, 9, 1.4], [28, 6, 1], [25, 3, 1.7], [28, 10, 1], [23, 14, 1.3], [34, 4, 1.5]],
  [[40, 9, 1.7], [44, 2, 1], [43, 10, 1.3], [56, 8, 1.4], [54, 2, 1.2], [50, 9, 1], [59, 3, 1.4]],
  [[59, 10, 1], [52, 3, 1.3], [60, 0, 1.5]], [[67, 10, 1], [71, 2, 1.6], [75, 9, 1.5], [78, 1, 1]],
  [[80, 10, 1.3], [86, 4, 1.6]], [[80, 6, 1.4], [88, 11, 1]], [[93, 9, 1], [98, 10, 1.4], [101, 2, 1.4]],
  [[109, 2, 1.5], [110, 8, 1.3], [117, 10, 1], [124, 3, 1.3], [122, 8, 1.6], [130, 11, 1.2]],
  [[119, 3, 1.5], [120, 10, 1]], [[132, 4, 1], [139, 2, 1.6], [143, 10, 1], [133, 9, 1.6], [142, 5, 1.4], [146, 10, 1]],
];

export function defaultInk(value: string, font: FontStyle, rune = false) {
  return value === (rune ? 'arcane power' : 'The GEM STAFF') && font.family === (rune ? 'minecraft:alt' : 'embedded:sans')
    && !font.bold && !font.shadow && !font.italic && !font.underline && !font.strikethrough && !font.outline;
}

// 仅初始化时描一次。把每段的计算限制在笔触外接框内。
function paint(strokes: Stroke[], width: number, height: number) {
  const data = new Uint8Array(width * height * 16);
  for (const path of strokes) for (let i = 1; i < path.length; i++) {
    const [a, b, d] = path[i - 1]!, [x, y, w] = path[i]!;
    const dx = x - a, dy = y - b;
    const left = Math.max(0, Math.floor((Math.min(a, x) + 1) * 4));
    const top = Math.max(0, Math.floor((Math.min(b, y) + 1) * 4));
    for (let v = top; v < 4 * Math.min(height, Math.max(b, y) + 5); v++) {
      for (let u = left; u < 4 * Math.min(width, Math.max(a, x) + 5); u++) {
        const px = (u + .5) / 4 - 3 - a, py = (v + .5) / 4 - 3 - b;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
        if (Math.hypot(px - t * dx, py - t * dy) < (d + (w - d) * t) / 2) data[v * width * 4 + u] = 255;
      }
    }
  }
  return data;
}

const INK = /* glsl */ `
varying vec2 screen;
uniform sampler2D ink;
uniform vec2 extent;
uniform float opacity;
uniform bool rune;
float sampleInk(vec2 d){return texture2D(ink,screen+d/extent).r;}
void main(){
  float face=sampleInk(vec2(0.));
  float shade=sampleInk(vec2(-.9,-1.7));
  float edge=sampleInk(vec2(.55,.55))-sampleInk(vec2(-.55,-.55));
  vec3 gold=mix(vec3(1.,.85,.37),vec3(.83,.46,.125),screen.y);
  gold+=edge*vec3(.16,.25,.21);
  vec3 c=rune?vec3(.129,.053,.74):mix(vec3(.013,.004,.022),gold,face);
  gl_FragColor=vec4(c,opacity*(rune?face*.83:max(face,.83*shade)));
  #include <colorspace_fragment>
}`;
export function lettering(ctx: SetupContext, s: Scene, parent: Node, ch?: string, index = 0) {
  const rune = ch === undefined;
  const width = rune ? 154 : 32, height = rune ? 22 : 28;
  const x = rune ? -15 : positions[index]! - 436 + 9;
  const holder = s.group(x, rune ? -78 : -103, 2, parent);
  const { THREE } = ctx;
  const ink = s.keep(new THREE.DataTexture(paint(rune ? script : serif[ch] ?? [], width, height), width * 4, height * 4, THREE.RedFormat));
  ink.minFilter = ink.magFilter = THREE.LinearFilter;
  ink.needsUpdate = true;
  const opacity = { value: 0 };
  const plane = s.plane(holder, width, height, 0, INK, { ink: { value: ink }, opacity, rune: { value: rune }, extent: { value: new THREE.Vector2(width, height) } });
  plane.position.set(rune ? 0 : 4, rune ? 1 : -1, 0);
  return { holder, line: { setOpacity(value: number) { opacity.value = value; } } };
}
