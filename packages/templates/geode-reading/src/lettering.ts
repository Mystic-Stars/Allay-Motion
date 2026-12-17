import type { SetupContext } from '@allay/template-sdk';
import { fontOf } from '../../_lib/src/gui-kit';
import { clamp, smooth } from './layout';

// 每行一张实时生成的墨迹图。把书写顺序编码到红通道，逐字升起时无需逐字建材质。
const VERTEX = /* glsl */ `
varying vec2 vUv;
uniform float slant;
void main(){
  vUv=uv;
  vec3 p=position;
  p.x+=slant*(uv.y-.5);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const LETTERS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D marks;
uniform vec3 color;
uniform float progress;
void main(){
  float u=texture2D(marks,vec2(vUv.x,.5)).r;
  float a=smoothstep(0.,.42,progress-u);
  vec2 p=vec2(vUv.x,(vUv.y-.07)/max(.001,a)+.07);
  if(a<=0.||p.y<0.||p.y>1.||texture2D(marks,p).a<.5)discard;
  gl_FragColor=vec4(color,min(1.,2.*a));
  #include <colorspace_fragment>
}`;

// 展示体按横笔、竖笔和阶梯接头构造。M 和 W 的内侧各留一格，避免粗体填平字腔。
export function displayInk(ch: string, x: number, y: number) {
  if (y >= 14 || x >= (ch === 'M' || ch === 'W' ? 20 : ch === 'I' ? 8 : 14)) return false;
  const left = x < 4, right = x >= 10, top = y < 3, middle = y >= 6 && y < 9, base = y >= 11;
  const corners = (x < 2 || x >= 12) && (y < 2 || y >= 12);
  switch (ch) {
    case 'A': return !(y < 2 && (x < 2 || x >= 12)) && (top || middle || left || right);
    case 'S': return top || middle || base || (y < 6 ? left : right);
    case 'T': return top || (x >= 5 && x < 9);
    case 'P': return left || middle || top || (right && y < 8 && x + y < 21);
    case 'R': return left || top || (middle && x < 12) || (right && (x < 12 || y !== 6 && y !== 7));
    case 'G': return top || base || left || (middle && x >= 6) || (right && y >= 6);
    case 'E': return top || base || left || middle;
    case 'O': return !corners && (left || right || top || base);
    case 'I': return x >= 2 && x < 6;
    case 'V': return y < 9 ? left || right : Math.abs(x - 6.5) < (y < 12 ? 5 : 3);
    case 'M': case 'W': {
      const v = ch === 'M' ? y : 13 - y, u = Math.min(x, 19 - x);
      return u < 4 || (v >= 2 && v < 10 && u >= 2 * Math.floor(v / 2) && u < 4 + 2 * Math.floor(v / 2));
    }
    default: return false;
  }
}

type Group = InstanceType<SetupContext['THREE']['Group']>;
export function lettering(ctx: SetupContext, keep: <T extends { dispose(): void }>(v: T) => T) {
  const { THREE, params } = ctx;
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
  return function line(parent: Group, key: string, text: string, x: number, y: number, size: number,
    maxWidth: number, color: string, heading = false, right = false) {
    const font = fontOf(params[`${key}Font`]);
    const block = heading && font.bold && (font.family === 'embedded:default' || font.family === 'minecraft:default')
      && !font.italic && !font.underline && !font.strikethrough && !font.outline;
    const body = key === 'leftText' || key === 'rightText';
    const halfBold = body && font.bold && (font.family === 'embedded:default' || font.family === 'minecraft:default');
    const chars = Array.from(segmenter.segment(text), a => a.segment);
    const glyphs = chars.map(ch => {
      const bmp = ctx.text.rasterize({ text: ch, font: { ...font, bold: halfBold ? false : font.bold, shadow: false }, align: 'left', size, cells: 2 });
      const display = block && /^[ASTRGEWMPOIV]$/u.test(ch) && bmp.height === 16;
      const width = ch === ' ' ? 7 : Math.max(1, bmp.width);
      const advance = display ? (ch === 'M' || ch === 'W' ? 22 : ch === 'I' ? 10 : 16) : width + (halfBold && ch !== ' ' ? 1 : 0);
      return { bmp, advance, display, ch };
    });
    const w = Math.max(1, glyphs.reduce((sum, g) => sum + g.advance, 0));
    const h = Math.max(1, ...glyphs.map(g => g.bmp.height));
    const data = new Uint8Array(w * h * 4);
    let start = 0;
    for (const [i, g] of glyphs.entries()) {
      const { bmp, advance, display, ch } = g;
      for (let j = 0; j < advance; j++) {
        for (let row = 0; row < h; row++) {
          const k = 4 * ((h - row - 1) * w + start + j);
          data[k] = Math.round(255 * i / Math.max(1, glyphs.length - 1));
          const v = row - Math.floor((h - bmp.height) / 2);
          if (v < 0 || v >= bmp.height) continue;
          const at = (col: number) => col >= 0 && col < bmp.width && bmp.data[v * bmp.width + col];
          if (display ? displayInk(ch, j, v) : at(j) || (halfBold && at(j - 1))) data[k + 3] = 255;
        }
      }
      start += advance;
    }
    const marks = keep(new THREE.DataTexture(data, w, h, THREE.RGBAFormat));
    marks.magFilter = marks.minFilter = THREE.NearestFilter;
    marks.needsUpdate = true;
    const progress = { value: 0 };
    // rasterize 只提供字面，斜体在几何阶段错切，并给左右端预留倾斜量。
    const ratio = block ? (key === 'title' ? .336 : .353) : key === 'description' ? .452
      : key === 'runes' && font.family === 'minecraft:alt' ? .925 : halfBold ? .436 : .5;
    const step = size * ratio;
    const shear = font.italic ? h * size * .115 : 0;
    const fit = Math.min(1, maxWidth / Math.max(1, (w - (block ? 2 : 0)) * step + shear));
    const width = w * step * fit, height = h * size * .5 * Math.min(1, fit * 1.24);
    const material = keep(new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: LETTERS,
      uniforms: { marks: { value: marks }, color: { value: new THREE.Color(color) }, progress, slant: { value: shear * fit } },
      transparent: true, depthWrite: false,
    }));
    const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, height)), material);
    mesh.position.set(x + (right ? -.5 : .5) * width, -y - height / 2, 3);
    mesh.renderOrder = 3;
    parent.add(mesh);
    return (p: number) => {
      progress.value = 1.43 * clamp(p);
      mesh.visible = p > 0 && text.length > 0;
    };
  };
}

// 允许手动换行。过长的段落优先在空格处折行，组合字与代理对都作为一个字素。
export function notes(text: string, limit: number, rows: number) {
  if (!text) return [];
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const result: string[] = [];
  for (const paragraph of text.split('\n')) {
    const chars = Array.from(segmenter.segment(paragraph), v => v.segment);
    while (chars.length > limit && result.length < rows - 1) {
      const space = chars.lastIndexOf(' ', limit);
      result.push(chars.splice(0, space >= .65 * limit ? space + 1 : limit).join('').trim());
    }
    result.push(chars.join('').trim());
  }
  // 多个手动换行耗尽行数时，将尾段均分到可用行，避免整段挤入一条超宽纹理。
  const tail = result.slice(rows - 1).join(' ').trim();
  if (Array.from(segmenter.segment(tail)).length > limit * 2) {
    const all = Array.from(segmenter.segment(text.replace(/\n+/gu, ' ')), v => v.segment);
    const perRow = Math.ceil(all.length / rows);
    return Array.from({ length: rows }, (_, i) => all.slice(i * perRow, (i + 1) * perRow).join('').trim());
  }
  if (result.length > rows) result.push(result.splice(rows - 1).join(' ').trim());
  return result;
}

// 正文允许手动分成两段或三段。长行在列宽内缩放，避免把段尾挤到下一段的起笔时刻。
export function columnNotes(text: string, right: boolean) {
  return notes(text, right ? 37 : 45, 11);
}

export function paragraphAt(f: number, start: number, i: number, count: number) {
  const phase = i / Math.max(1, count - 1);
  return smooth(f, start + phase * 31, start + phase * 31 + 19);
}
