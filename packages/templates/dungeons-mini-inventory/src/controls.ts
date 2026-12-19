// 十字键、确认勾、战力菱形和缺图符号合成一张小图集。单个图形用本地坐标 [-1,1] 绘制。
import type { SetupContext } from '@allay/template-sdk';
import type { Gui } from '../../_lib/src/gui-kit';
import { diamondSd } from '../../_lib/src/dungeons/enchant';
import { rowY, type MenuFrame, type MenuLayout, type MenuPlan } from './layout';

const SIZE = 64;
const GLYPHS = ['pad', 'up', 'down', 'check', 'diamond', 'missing', 'empty', 'pointer'] as const;
type Glyph = (typeof GLYPHS)[number];

function ink(glyph: Glyph, x: number, y: number): number {
  const u = Math.abs(x);
  const v = Math.abs(y);
  const radius = diamondSd(x, y, 0, 0, 0);
  switch (glyph) {
    case 'pad': {
      const d = Math.max(Math.min(u, v) - 0.32, Math.max(u, v) - 0.92);
      if (d > 0) return 0;
      if (d > -0.055) return 0.06;
      if (d > -0.13) return y < 0 || (v < 0.25 && x < 0) ? 0.54 : 0.16;
      if (Math.abs(u - 0.58) + v < 0.14) return 0.88;
      return Math.max(u, v) < 0.18 ? 0.12 : 0.28;
    }
    case 'up':
    case 'down': {
      const height = glyph === 'up' ? -y : y;
      return height > 0.44 && height + u * 1.3 < 0.73 ? 1 : 0;
    }
    case 'check':
      return x >= -0.63 && x <= 0.66 && Math.abs(y - 0.36 + Math.abs(x + 0.15)) < 0.16 ? 1 : 0;
    case 'diamond':
      return radius < 0.63 ? 1 : 0;
    case 'missing':
      return Math.abs(radius - 0.49) < 0.06 || radius < 0.13 ? 1 : 0;
    case 'empty':
      return Math.abs(u - v) < 0.06 && u < 0.84 ? 1 : 0;
    case 'pointer':
      return x > -0.64 && x + v * 1.3 < 0.68 ? 1 : 0;
  }
}

function glyphMap(ctx: SetupContext) {
  const { THREE } = ctx;
  const data = new Uint8Array(SIZE * SIZE * GLYPHS.length * 4);
  GLYPHS.forEach((glyph, i) => {
    for (let row = 0; row < SIZE; row++) {
      const y = 2 * (row + 0.5) / SIZE - 1;
      for (let col = 0; col < SIZE; col++) {
        const x = 2 * (col + 0.5) / SIZE - 1;
        const offset = 4 * ((SIZE - row - 1) * GLYPHS.length * SIZE + SIZE * i + col);
        const value = ink(glyph, x, y);
        data.fill(glyph === 'pad' ? Math.round(255 * Math.sqrt(value)) : 255, offset, offset + 3);
        data[offset + 3] = value > 0 ? 255 : 0;
      }
    }
  });
  const map = new THREE.DataTexture(data, SIZE * GLYPHS.length, SIZE, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function controls(ctx: SetupContext, gui: Gui, plan: MenuPlan, layout: MenuLayout, showPad: boolean, focusColor: string) {
  const map = glyphMap(ctx);
  const marks = gui.quads(8 + plan.slots.length, map, 173);
  function mark(i: number, glyph: Glyph, x: number, y: number, size: number, color: string, opacity = 1) {
    const tile = GLYPHS.indexOf(glyph);
    marks.rect(i, x - size / 2, y - size / 2, size, size);
    marks.uv(i, tile / GLYPHS.length, 0, (tile + 1) / GLYPHS.length, 1);
    marks.color(i, color, opacity);
  }
  plan.slots.forEach((entry, i) => {
    if (entry?.power != null) mark(i + 8, 'diamond', 146, rowY(i) + 18, 14, '#d4c5a5');
  });
  const fallback = gui.quads(plan.slots.length + 2, map, 284);
  return {
    missing(index: number, empty: boolean, x: number, y: number, size: number, visible: boolean) {
      const tile = GLYPHS.indexOf(empty ? 'empty' : 'missing');
      fallback.rect(index, x - size / 2, y - size / 2, size, size);
      fallback.uv(index, tile / GLYPHS.length, 0, (tile + 1) / GLYPHS.length, 1);
      fallback.color(index, empty ? '#736675' : '#f2dfb7', visible ? 0.84 : 0);
    },
    update(f: MenuFrame) {
      if (showPad) {
        const size = 68 - 3 * f.tap;
        const up = plan.direction < 0 ? f.tap : 0;
        const down = plan.direction > 0 ? f.tap : 0;
        mark(0, 'pad', 310, 62, size, '#beb7c7');
        mark(1, 'up', 310, 62, size, '#ffffff', 0.7);
        mark(2, 'down', 310, 62, size, '#ffffff', 0.7);
        mark(3, plan.direction < 0 ? 'up' : 'down', 310, 62, size + 4, '#ffdc68', up + down);
      }
      const activeY = rowY(f.active);
      const checked = plan.slots[f.active] ? 1 : 0;
      mark(4, 'diamond', 320, activeY, 38 + 6 * f.pop, '#64e4a2', checked);
      mark(5, 'check', 320, activeY, 26 + 4 * f.pop, '#09271b', checked);
      mark(6, 'pointer', 22, f.selectedY, 21, focusColor);
      mark(7, 'diamond', 336, layout.footer, 12, '#64e4a2', f.flash);
      marks.commit();
      fallback.commit();
    },
    dispose() { marks.dispose(); fallback.dispose(); map.dispose(); },
  };
}
