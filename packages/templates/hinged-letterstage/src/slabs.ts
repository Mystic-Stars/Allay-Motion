import type { SetupContext } from '@allay/template-sdk';
import type { LetterStyle } from '../../_lib/src/extruded-title';

// 两行默认英文用五格高的粗笔画。内孔与外框分开挤出，换字或换字体走公开光栅接口。
const glyphs: Record<string, readonly string[]> = {
  M: ['##000##','###0###','#######','##0#0##','##000##'],
  I: ['##','##','##','##','##'],
  N: ['####000###','#####00###','###0##0###','###00#####','###000####'],
  E: ['#####','##000','#####','##000','#####'],
  S: ['#####','##000','#####','000##','#####'],
  H: ['##0##','##0##','#####','##0##','##0##'],
  A: ['#####','##0##','##0##','#####','##0##'],
  F: ['#####','##000','#####','##000','##000'],
  T: ['#######','00###00','00###00','00###00','00###00'],
  C: ['#####','##000','##000','##000','#####'],
  V: ['###00###','###00###','###00###','0######0','000##000'],
  L: ['##000','##000','##000','##000','#####'],
  O: ['#####','##0##','##0##','##0##','#####'],
};

export function slabLayout(gold: boolean) {
  // 金字三个 I 保留窄身，最右 N 留出斜脚。字间距含两侧各自的描边。
  const widths = gold ? [49,21,56,21,49,21,48,49,48,21,49,55] : [70,21,56,47,47,47,47,47,49];
  const span = gold ? 545 : 466;
  const gap = (span - widths.reduce((sum, w) => sum + w, 0)) / (widths.length - 1);
  let x = -span / 2;
  return widths.map(width => {
    const center = x + width / 2;
    x += width + gap;
    return { center, width };
  });
}

export function slabs(ctx: SetupContext, style: LetterStyle, gold: boolean) {
  const T = ctx.THREE;
  const group = new T.Group();
  const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  const edge = new T.Color(style.outline), wall = new T.Color(style.side);
  const geometry: InstanceType<typeof T.BufferGeometry>[] = [];
  const letters = slabLayout(gold).map(({ center, width }, index) => {
    const rows: readonly string[] = glyphs[style.text[index]!]!;
    const cell = width / rows[0]!.length;
    const h = style.height / rows.length;
    const coords: number[] = [], colors: number[] = [], indices: number[] = [];
    type Point = [number, number, number];
    const quad = (a: Point, b: Point, c: Point, d: Point, rim = false) => {
      const offset = coords.length / 3;
      coords.push(...a, ...b, ...c, ...d);
      const ink = rim ? edge : wall;
      for (let i = 0; i < 4; i++) colors.push(ink.r, ink.g, ink.b);
      indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
    };
    const solid = (x: number, y: number) => rows[y]?.[x] === '#';
    for (const [y, line] of rows.entries()) for (let x = 0; x < line.length; x++) {
      if (!solid(x, y)) continue;
      // 侧笔向内扩展，补足正投影时的笔画宽度，字间留缝保持不变。
      const inset = gold ? 1.55 : .95;
      const l = x * cell - width / 2 - (x > 0 && !solid(x-1,y) ? inset : 0);
      const r = (x + 1) * cell - width / 2 + (x + 1 < line.length && !solid(x+1,y) ? inset : 0);
      const top = style.height / 2 - y * h, bottom = top - h;
      const a: Point = [l, top, 0], b: Point = [r, top, 0], c: Point = [r, bottom, 0], d: Point = [l, bottom, 0];
      const back = (point: Point): Point => [
        point[0] - (center + point[0]) * .047, point[1] - .79 * style.depth, -style.depth,
      ];
      const aa = back(a), bb = back(b), cc = back(c), dd = back(d);
      const m = style.rim;
      const rimTopLeft: Point = [l - m, top + m, -.08];
      const rimTopRight: Point = [r + m, top + m, -.08];
      const rimBottomRight: Point = [r + m, bottom - m, -.08];
      const rimBottomLeft: Point = [l - m, bottom - m, -.08];
      quad(a, b, c, d);
      quad(rimTopLeft, rimTopRight, rimBottomRight, rimBottomLeft, true);
      quad(aa,bb,cc,dd,true);
      if (!solid(x-1,y)) quad(a,d,dd,aa);
      if (!solid(x+1,y)) quad(b,c,cc,bb);
      if (!solid(x,y-1)) quad(a,b,bb,aa);
      if (!solid(x,y+1)) quad(d,c,cc,dd);
    }
    const geo = new T.BufferGeometry();
    geometry.push(geo);
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(coords), 3));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(colors), 3));
    geo.setIndex(indices);
    const object = new T.Group();
    object.add(new T.Mesh(geo, material));
    object.position.x = center;
    group.add(object);
    return { object, center };
  });
  return { group, letters, dispose() { material.dispose(); for (const g of geometry) g.dispose(); } };
}
