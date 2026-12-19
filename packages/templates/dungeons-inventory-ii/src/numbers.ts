// 格内数字与战力滚轮共用一份运行时字形，字宽按最宽的数字固定，跨越 99/100 时只移动需要进位的列。
import type { FontStyle, SetupContext } from '@allay/template-sdk';
import type { Gui, Quads } from '../../_lib/src/gui-kit';
import type { EquipmentPlan, InventoryLayout } from './layout';

export function numberAtlas(ctx: SetupContext, font: FontStyle) {
  const { THREE } = ctx;
  const glyphs = Array.from('0123456789', (text) => ctx.text.rasterize({ text, size: 2, cells: 2, font }));
  const width = Math.max(...glyphs.map((g) => g.width), 1) + 2;
  const height = Math.max(...glyphs.map((g) => g.height), 1) + 2;
  const data = new Uint8Array(10 * width * height * 4);
  glyphs.forEach((glyph, i) => {
    const left = i * width + Math.floor((width - glyph.width) / 2);
    glyph.data.forEach((ink, n) => {
      if (!ink) return;
      const y = height - 2 - Math.floor(n / glyph.width);
      const x = left + n % glyph.width;
      data.fill(255, 4 * (y * 10 * width + x), 4 * (y * 10 * width + x + 1));
    });
  });
  const map = new THREE.DataTexture(data, width * 10, height, THREE.RGBAFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;

  function digit(batch: Quads, i: number, value: string, x: number, y: number, h: number, color: string) {
    if (!value) {
      batch.hide(i);
      batch.uv(i, 0, 0, 0, 0);
      batch.color(i, '#ffffff', 0);
      return;
    }
    const w = Math.min(h * width / height, h * 0.78);
    batch.rect(i, x - w / 2, y - h / 2, w, h);
    batch.uv(i, Number(value) / 10, 0, (Number(value) + 1) / 10, 1);
    batch.color(i, color);
  }
  return { map, digit, aspect: Math.min(width / height, 0.78) };
}

export type Numbers = ReturnType<typeof numberAtlas>;

export function powerWheel(ctx: SetupContext, gui: Gui, layout: InventoryLayout, plan: EquipmentPlan, numbers: Numbers) {
  const { block } = layout;
  const digits = gui.quads(8, numbers.map, 125);
  const cx = 420;
  const cy = 900;
  const height = 74;
  const advance = height * numbers.aspect;
  ctx.clip(digits.object, {
    x: (cx - block.width / 2) * gui.unit, y: (block.height / 2 - cy) * gui.unit,
    width: 252 * gui.unit, height: height * gui.unit,
  });
  const step = Math.sign(plan.after - plan.before);
  return {
    show(value: number) {
      const whole = step < 0 ? Math.ceil(value) : Math.floor(value);
      const part = Math.abs(value - whole);
      const current = String(whole);
      const next = String(whole === plan.after ? whole : whole + step);
      const places = current.length + (next.length - current.length) * part;
      for (let i = 0; i < 4; i++) {
        const a = current.at(-1 - i) ?? '';
        const b = next.at(-1 - i) ?? '';
        const x = cx + ((places - 1) / 2 - i) * advance;
        const offset = a === b ? 0 : step * part * height;
        numbers.digit(digits, 2 * i, a, x, cy - offset, height, '#fffdf4');
        numbers.digit(digits, 2 * i + 1, a === b ? '' : b, x, cy + step * height - offset, height, '#fffdf4');
      }
      digits.commit();
    },
    dispose: digits.dispose,
  };
}
