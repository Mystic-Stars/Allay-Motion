// 074 逐字标题 allay.builtin.kinetic-title（docs/templates/kinetic-title.md）。标题：两行字一个字一个字进来、停留、再一个字一个字退出。
// 每一行用 ctx.text.rasterize 取整行的墨迹做成一张小贴图，每个字是这张图里的一段，一行一个网格（一次绘制）：
// 每个字各自位移、缩放、转动，厚度（shadowDepth）是同一个字往右下错开的几层暗色。时间公式和每个字的动作在 layout.ts。
import type { FontStyle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { sampleCues } from '../../_lib/src/cues';
import { CHAR_MODES, charIn, charOut, charProgress, LAND_AT, outOrder, stagger, titleBlock, type CharMode, type CharPose } from './layout';

type Three = SetupContext['THREE'];
type Mesh = InstanceType<Three['Mesh']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 取墨迹时一个字体像素切成 2 × 2 格（内嵌 Unifont 的中文是半像素的点阵） */
const CELLS = 2;

const modeOf = (v: unknown, fallback: CharMode): CharMode => CHAR_MODES.find((m) => m === v) ?? fallback;

/** #RRGGBB 的每个通道（sRGB 值）乘 k，游戏的阴影就是 × 1/4 */
function shade(hex: string, k: number): string {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  const c = (s: number) => Math.round(((n >> s) & 255) * k).toString(16).padStart(2, '0');
  return `#${c(16)}${c(8)}${c(0)}`;
}

interface Glyph {
  /** 这个字在整行墨迹里的列范围（格） */
  x0: number;
  x1: number;
  /** 在全部有墨的字里的序号（决定先后）；空格是 −1 */
  order: number;
  spin: number;
}

interface Line {
  glyphs: Glyph[];
  /** 整行的宽高（格） */
  cols: number;
  rows: number;
  size: number;
  color: string;
  layers: number;
}

/** 一行字的墨迹和每个字的列范围。字的左边 = 量“前面的字 + x”的宽度减去“x”的宽度（行尾空格也算进去） */
function measureLine(ctx: SetupContext, text: string, size: number, font: FontStyle): { bitmap: { width: number; height: number; data: Uint8Array }; lefts: number[]; chars: string[] } | null {
  const chars = Array.from(text);
  if (chars.length === 0 || text.trim() === '') return null;
  const raster = (s: string) => ctx.text.rasterize({ text: s, size, align: 'left', font, cells: CELLS });
  const bitmap = raster(text);
  if (bitmap.width === 0 || bitmap.height === 0) return null;
  const xw = raster('x').width;
  const lefts: number[] = [0];
  for (let i = 1; i < chars.length; i++) {
    const w = raster(chars.slice(0, i).join('') + 'x').width - xw;
    lefts.push(Math.min(bitmap.width, Math.max(lefts[i - 1]!, w)));
  }
  lefts.push(bitmap.width);
  return { bitmap, lefts, chars };
}

const template: TemplateModule = {
  setup(ctx: SetupContext): TemplateInstance {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.2), num(params.hold, 2), num(params.outDuration, 1));
    const modeIn = modeOf(params.charIn, 'drop');
    const modeOut = modeOf(params.charOut, 'drop');
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const margin = Math.max(0, num(params.margin, 60));
    const depth = Math.max(0, Math.round(num(params.shadowDepth, 2)));
    const baseSize = Math.max(1, num(params.scale, 20));
    const rng = ctx.random('spin');

    // 先按未缩放的大小量两行，定下整块的缩放，再按缩放后的大小取墨迹（位图字体的格数和大小无关，系统字体按实际大小画）
    const titleFont = fontOf(params.titleFont);
    const subtitleFont = fontOf(params.subtitleFont);
    const ratio = Math.min(1, Math.max(0.2, num(params.subtitleSize, 0.5)));
    const probe = (text: string, size: number, font: FontStyle) => {
      const m = measureLine(ctx, text, size, font);
      return m ? { width: (m.bitmap.width * size) / CELLS, height: (m.bitmap.height * size) / CELLS } : null;
    };
    const titleText = str(params.title, '');
    const subtitleText = str(params.subtitle, '');
    const block = titleBlock(stage, baseSize, ratio, probe(titleText, baseSize, titleFont), probe(subtitleText, baseSize * ratio, subtitleFont), margin);
    const k = block.fit;
    const tl = anchorTopLeft(stage, anchor, block.width * k, block.height * k, margin);
    const left = -stage.width / 2 + tl.x;
    let top = stage.height / 2 - tl.y;

    const lines: { line: Line; mesh: Mesh; pos: Float32Array; col: Float32Array; posAttr: InstanceType<Three['BufferAttribute']>; colAttr: InstanceType<Three['BufferAttribute']>; ox: number; oy: number; tex: InstanceType<Three['DataTexture']> }[] = [];
    let inkCount = 0;
    const build = (text: string, size: number, font: FontStyle, color: string) => {
      const m = measureLine(ctx, text, size, font);
      if (!m) return;
      const { bitmap, lefts, chars } = m;
      const cell = size / CELLS;
      const W = bitmap.width;
      const H = bitmap.height;
      // 贴图：白色，alpha 是墨迹；DataTexture 第一行是底部
      const data = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const o = ((H - 1 - y) * W + x) * 4;
          data[o] = data[o + 1] = data[o + 2] = 255;
          data[o + 3] = bitmap.data[y * W + x] ? 255 : 0;
        }
      const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      const glyphs: Glyph[] = chars.map((ch, i) => ({ x0: lefts[i]!, x1: lefts[i + 1]!, order: ch.trim() === '' || lefts[i + 1]! <= lefts[i]! ? -1 : inkCount++, spin: rng.range(-1, 1) }));
      // 厚度：shadowDepth 层往右下错开的暗色；为 0 时照字体参数的阴影画一层（游戏的阴影：错开 1 个字体像素、颜色 × 1/4）
      const layers = depth > 0 ? depth : font.shadow === false ? 0 : 1;
      const line: Line = { glyphs, cols: W, rows: H, size, color, layers };
      const quads = glyphs.length * (layers + 1);
      const pos = new Float32Array(quads * 12);
      const col = new Float32Array(quads * 16);
      const uv = new Float32Array(quads * 8);
      const index: number[] = [];
      const scratch = new THREE.Color();
      for (let L = 0; L <= layers; L++) {
        // 先画最深的一层，正面最后画（盖在所有厚度上面）
        const layer = layers - L;
        const hex = layer === 0 ? color : shade(color, depth > 0 ? 0.25 + 0.2 * (1 - layer / depth) : 0.25);
        scratch.set(hex);
        for (let g = 0; g < glyphs.length; g++) {
          const q = L * glyphs.length + g;
          const { x0, x1 } = glyphs[g]!;
          uv.set([x0 / W, 1, x0 / W, 0, x1 / W, 0, x1 / W, 1], q * 8);
          for (let v = 0; v < 4; v++) col.set([scratch.r, scratch.g, scratch.b, 0], q * 16 + v * 4);
          index.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
        }
      }
      const geometry = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(pos, 3);
      const colAttr = new THREE.BufferAttribute(col, 4);
      geometry.setAttribute('position', posAttr);
      geometry.setAttribute('color', colAttr);
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setIndex(index);
      const material = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      ctx.scene.add(mesh);
      // 这一行在整块里水平居中
      const lineW = W * cell;
      lines.push({ line, mesh, pos, col, posAttr, colAttr, ox: left + ((block.width * k - lineW) / 2), oy: top, tex });
      top -= H * cell + block.gap * k;
    };
    build(titleText, block.titleSize * k, titleFont, rgbOf(params.titleColor, '#FFFF55'));
    build(subtitleText, block.subtitleSize * k, subtitleFont, rgbOf(params.subtitleColor, '#FFFFFF'));

    const inSt = stagger(inkCount, win.in, Math.max(0, num(params.stagger, 0.06)));
    const outSt = stagger(inkCount, win.out, Math.max(0, num(params.stagger, 0.06)));
    const outRank = new Array<number>(inkCount);
    outOrder(modeOut, inkCount).forEach((g, r) => (outRank[g] = r));

    if (typeof params.sound === 'string' && inkCount > 0) {
      const times = inSt.starts.map((s) => s + inSt.length * LAND_AT[modeIn]);
      const gain = num(params.volume, 0.5);
      for (const at of sampleCues(times)) ctx.audio.cue(params.sound, at, { gain });
    }

    const pose = (t: number, order: number, spin: number): CharPose => {
      const q = charProgress(t, outSt, outRank[order] ?? 0);
      return q > 0 ? charOut(modeOut, q, spin) : charIn(modeIn, charProgress(t, inSt, order));
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        for (const { line, pos, col, posAttr, colAttr, ox, oy } of lines) {
          const cell = line.size / CELLS;
          const h = line.rows * cell;
          const n = line.glyphs.length;
          for (let g = 0; g < n; g++) {
            const gl = line.glyphs[g]!;
            const p = gl.order < 0 ? { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 0 } : pose(t, gl.order, gl.spin);
            const hw = ((gl.x1 - gl.x0) * cell) / 2;
            const hh = h / 2;
            const cx = ox + ((gl.x0 + gl.x1) * cell) / 2 + p.dx * h;
            const cy = oy - hh + p.dy * h;
            const c = Math.cos(p.rot);
            const s = Math.sin(p.rot);
            // 左上、左下、右下、右上
            const corners = [-hw, hh, -hw, -hh, hw, -hh, hw, hh];
            for (let L = 0; L <= line.layers; L++) {
              const layer = line.layers - L;
              const off = layer * line.size;
              const q = L * n + g;
              for (let v = 0; v < 4; v++) {
                const lx = corners[v * 2]! * p.sx;
                const ly = corners[v * 2 + 1]! * p.sy;
                pos[q * 12 + v * 3] = cx + lx * c - ly * s + off;
                pos[q * 12 + v * 3 + 1] = cy + lx * s + ly * c - off;
                pos[q * 12 + v * 3 + 2] = 0;
                col[q * 16 + v * 4 + 3] = p.alpha;
              }
            }
          }
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
        }
      },
      dispose() {
        for (const { mesh, tex } of lines) {
          mesh.geometry.dispose();
          (mesh.material as InstanceType<Three['Material']>).dispose();
          tex.dispose();
        }
      },
    };
  },
};

export default template;
