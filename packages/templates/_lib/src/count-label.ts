// 物品角标和素面读数使用 SDK 的原生文字，字形在 setup 中各建一次。
import type { FontStyle, SetupContext } from '@allay/template-sdk';

type Alignment = 'left' | 'center' | 'right';

export function labelStart(width: number, spare: number, align: Alignment): number {
  return -width / 2 + (align === 'left' ? 0 : align === 'center' ? spare / 2 : spare);
}

export function countLabel(ctx: SetupContext, places: number, font: FontStyle, size: number, color: string, prefix = '') {
  const group = new ctx.THREE.Group();
  const create = (text: string) => {
    const t = ctx.text.create({ text, font, size, color, align: 'left' });
    group.add(t.object);
    return t;
  };
  const head = prefix ? create(prefix) : null;
  const slots = Array.from({ length: places }, () => Array.from('0123456789', create));
  const advance = Math.max(size, ...slots[0]!.map((d) => d.width));
  const width = (head?.width ?? 0) + places * advance;
  return {
    group, width, advance,
    show(value: number, opacity: number, align: Alignment) {
      const text = String(value);
      const spare = (places - text.length) * advance;
      let x = labelStart(width, spare, align);
      if (head) {
        head.object.position.x = x;
        head.setOpacity(opacity);
        x += head.width;
      }
      slots.forEach((row, i) => {
        row.forEach((glyph, j) => {
          glyph.object.visible = text[i] === String(j);
          if (!glyph.object.visible) return;
          glyph.object.position.x = x;
          glyph.setOpacity(opacity);
        });
        x += advance;
      });
    },
  };
}
