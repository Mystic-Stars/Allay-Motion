import type { FontStyle, SetupContext, TextBitmap } from '@allay/template-sdk';
import type { showcase } from '../../_lib/src/showcase';
import { SLOT_PITCH, WINDOW_Y, WINDOW_HEIGHT } from './motion';

type Stage = ReturnType<typeof showcase>;
type Node = InstanceType<SetupContext['THREE']['Object3D']>;

// 交界两侧先按覆盖率混合显示色，再送入引擎的线性帧管线。边缘宽度跟着输出分辨率，
// 保留窄至一像素的反光。所有坐标均为局部设计尺寸，矩形右、下边界为开区间。
const COVERAGE = `
  varying vec2 screen;
  float linearGray(float value) {
    float c = value / 255.;
    return c <= .04045 ? c / 12.92 : pow((c + .055) / 1.055, 2.4);
  }
  float box(vec2 p, vec4 bounds) {
    vec2 d = min(p - bounds.xy, bounds.zw - p);
    vec2 cover = clamp(.5 + d / max(1.7 * fwidth(p), vec2(.001)), 0., 1.);
    return cover.x * cover.y;
  }
  vec4 gray(float value, float alpha) {
    return vec4(vec3(linearGray(value)), alpha);
  }
`;

export function hangingFrame(s: Stage, plate: Node) {
  // 数字框近端略宽，底边比顶边向右约一个像素。右侧长牌在它后面，反光贯穿上边。
  const frame = s.plane(plate, 190, 65, 0, COVERAGE + `
    void main() {
      vec2 p = screen * vec2(190., 65.) - vec2(2.);
      vec2 t = vec2(p.x, p.y - .0034 * (p.x - 55.));
      float tag = max(box(t, vec4(52.,11.9,181.55,49.45)),
                  max(box(t, vec4(52.,14.,183.4,47.35)), box(t, vec4(52.,16.,185.92,45.3))));
      float c = 2.;
      c = mix(c, 84., max(box(t, vec4(53.,14.,181.25,47.35)), box(t, vec4(53.,16.,183.4,45.3))));
      c = mix(c, 196., max(box(t, vec4(53.,14.,179.25,44.65)), box(t, vec4(53.,14.,181.25,42.6))));
      c = mix(c, 254., box(t, vec4(53.,14.,181.25,17.78)));
      vec2 q = vec2(p.x + .45 - .014 * p.y, p.y);
      float rim = box(q, vec4(0.,0.,55.85,60.3));
      float tile = mix(1., 83., box(q, vec4(2.05,2.,53.74,58.23)));
      tile = mix(tile, 196., box(q, vec4(2.05,2.,53.74,54.25)));
      tile = mix(tile, 255., box(q, vec4(2.05,2.,53.74,4.45)));
      tile = mix(tile, 2., box(q, vec4(6.22,6.14,49.67,50.48)));
      tile = mix(tile, 137., box(q, vec4(8.19,8.44,47.62,48.4)));
      float cover = max(tag, rim);
      gl_FragColor = gray(mix(c, tile, rim), 1. - pow(1. - cover, 1.85));
    }`, {});
  frame.position.set(93, -30.5, 0);
  frame.renderOrder = 3;
}

export function slider(s: Stage, rail: Node) {
  const track = s.plane(rail, 232, 33, 0, COVERAGE + `
    void main() {
      vec2 p = screen * vec2(232.,33.) - vec2(2.);
      float a = box(p, vec4(0.,0.,227.35,28.72));
      float c = mix(57., 253., box(p, vec4(0.,2.04,225.27,28.72)));
      c = mix(c, 137., box(p, vec4(2.05,2.04,225.27,26.48)));
      gl_FragColor = gray(c, a);
    }`, {});
  track.position.set(319.29, -253.05, 0);
  track.renderOrder = 2;
  const grip = s.plane(rail, 32, 28, 0, COVERAGE + `
    void main() {
      vec2 p = screen * vec2(32.,28.) - vec2(2.);
      float c = mix(83., 254., box(p, vec4(2.,0.,28.55,22.37)));
      c = mix(c, 196., box(p, vec4(2.,2.,26.53,22.37)));
      for (int i = 0; i < 6; i++) {
        float x = 3.6 + 3.88 * float(i);
        c = mix(c, 136., box(p, vec4(x,4.12,x+2.1,20.28)));
      }
      gl_FragColor = gray(c, box(p, vec4(0.,0.,28.55,24.48)));
    }`, {});
  grip.renderOrder = 3;
  grip.position.y = -252.85;
  return grip;
}

export function button(s: Stage, page: Node, extra: number) {
  const background = s.plane(page, 118, 24, 0, COVERAGE + `
    void main() {
      vec2 p = screen * vec2(118.,24.);
      gl_FragColor = gray(61.5, box(p, vec4(2.14,2.08,115.86,21.92)));
    }`, {});
  background.position.set(319, -333.28 - extra, 0);
  background.renderOrder = 1;
}

// 只在资源栈提供常规游戏点阵时启用紧排。E 压窄一格，I 取竖笔，
// X 的上段延长一格，四个字母统一六格高。所有笔画来自当前字体。
export function compactExit(glyphs: readonly TextBitmap[]): TextBitmap | null {
  const [e, x, i, t] = glyphs;
  if (!e || !x || !i || !t || e.width !== 6 || x.width !== 6 || i.width !== 4 || t.width !== 6) return null;
  if (glyphs.some(g => g.height !== 8 || !g.data.includes(1))) return null;
  const width = 18;
  const data = new Uint8Array(width * 6);
  for (let y = 0; y < 6; y++) {
    const row = y * width;
    const sourceY = y > 2 ? y + 1 : y;
    const eStart = e.width * sourceY;
    const bar = y === 2 ? Math.max(e.data[eStart + 1]!, e.data[eStart + e.width + 1]!) : e.data[eStart + 1]!;
    for (let col = 0; col < 4; col++) data[row + col] = col ? bar : e.data[eStart]!;
    for (let col = 0; col < 5; col++) {
      data[row + 5 + col] = x.data[Math.max(0, y - 1) * x.width + col]!;
      data[row + 13 + col] = t.data[sourceY * t.width + col]!;
    }
    data[row + 11] = i.data[sourceY * i.width + 1]!;
  }
  return { data, width, height: 6 };
}

export function gameCaption(ctx: SetupContext, s: Stage, parent: Node, text: string, font: FontStyle) {
  if (font.family !== 'minecraft:default' || font.bold || font.italic || font.shadow ||
      font.underline || font.strikethrough || font.outline) return null;
  const exit = text === 'EXIT';
  if (!exit && text !== 'Teams') return null;
  const raster = (value: string) => ctx.text.rasterize({ text: value, font, size: 1, cells: 1 });
  const glyph = exit ? compactExit([...text].map(raster)) : raster(text);
  if (!glyph || (!exit && (glyph.width !== 30 || glyph.height !== 8))) return null;
  // 留一圈透明像素。线性过滤只在两个相邻格子的边界插值，不会抹掉像素字的平直笔画。
  const w = glyph.width + 2;
  const h = glyph.height + 2;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < glyph.height; y++) {
    for (let x = 0; x < glyph.width; x++) {
      data[(y + 1) * w + x + 1] = glyph.data[y * glyph.width + x]! * 255;
    }
  }
  const mask = s.keep(new ctx.THREE.DataTexture(data, w, h, ctx.THREE.RedFormat));
  mask.magFilter = mask.minFilter = ctx.THREE.LinearFilter;
  mask.needsUpdate = true;
  const pitch = exit ? 1.723 : 2.545;
  const quad = s.plane(parent, w * pitch, h * pitch, 2, COVERAGE + `
    uniform sampler2D ink;
    uniform vec2 cells;
    uniform float paper, pen;
    void main() {
      vec2 p = screen * cells;
      vec2 edge = floor(p + .5);
      vec2 blend = clamp(.5 + (p - edge) / max(1.8 * fwidth(p), vec2(.001)), 0., 1.);
      vec2 uv = (edge - .5 + blend) / cells;
      float a = texture2D(ink, uv).r;
      if (a <= 0.) discard;
      gl_FragColor = gray(mix(paper, pen, a), 1.);
    }`, {
      ink: { value: mask }, cells: { value: new ctx.THREE.Vector2(w, h) },
      paper: { value: exit ? 61.5 : 196 }, pen: { value: exit ? 254 : 82 },
    });
  quad.renderOrder = 6;
  return quad;
}

// 名册窗口的高光、台阶和分隔条都在同一局部坐标中。把半个像素上的黑边按覆盖率着色，
// 避免放大期间边缘以半像素一跳。头像另在同一内窗高度的合成里滚动。
export function rosterFrame(ctx: SetupContext, s: Stage, page: Node) {
  const field = new ctx.THREE.Color('#7D7D7D');
  const border = s.plane(page, 565, 106, 0, COVERAGE + `
    uniform vec3 field;
    uniform float pitch, midY, halfHeight;
    void main() {
      vec2 p = screen * vec2(565., 106.) + vec2(37.5, 108.5);
      float body = max(box(p, vec4(46.2,111.2,593.8,211.86)),
                   max(box(p, vec4(42.8,111.2,597.2,208.6)), box(p, vec4(39.55,114.,600.45,205.4))));
      float c = mix(1., 83., max(box(p, vec4(46.2,113.88,593.8,209.4)), box(p, vec4(42.8,114.,597.2,205.4))));
      c = mix(c, 196., box(p, vec4(46.2,113.88,593.8,202.4)));
      c = mix(c, 255., box(p, vec4(56.25,113.88,583.75,117.38)));
      c = mix(c, 2., box(p, vec4(56.36,124.26,583.64,191.91)));
      c = mix(c, 205., box(p, vec4(56.36,191.91,583.64,195.5)));
      float inside = box(p, vec4(59.61, midY-halfHeight, 579.98, midY+halfHeight));
      vec3 color = mix(vec3(linearGray(c)), field, inside * inside);
      for (int i = 0; i < 6; i++) {
        float x = 319.55 + (float(i) - 2.5) * pitch;
        color = mix(color, vec3(linearGray(89.)), box(p, vec4(x-3.45,134.21,x+3.5,182.03)));
        color = mix(color, vec3(linearGray(250.)), box(p, vec4(x,134.21,x+3.5,182.03)));
      }
      gl_FragColor = vec4(color, 1. - pow(1. - body, 1.8));
    }`, {
      field: { value: field }, pitch: { value: SLOT_PITCH },
      midY: { value: WINDOW_Y }, halfHeight: { value: WINDOW_HEIGHT / 2 },
    });
  border.position.set(320, -161.5, 0);
  border.renderOrder = 1;
  return field;
}
