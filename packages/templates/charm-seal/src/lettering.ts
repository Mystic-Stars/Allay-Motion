import type { SetupContext } from '@allay/template-sdk';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, str } from '../../_lib/src/gui-kit';
import type { showcase } from '../../_lib/src/showcase';
import { headingAt } from './layout';

// 方头标题的横笔按五层分，竖笔更粗。每行只描述笔画起止，字距另算。
const capitals: Record<string, readonly string[]> = {
  M: ['1100011', '1110111', '1111111', '1101011', '1100011'],
  A: ['11111', '11011', '11111', '11011', '11011'],
  G: ['11111', '11000', '11011', '11011', '11111'],
  I: ['11', '11', '11', '11', '11'],
  C: ['1111', '1100', '1100', '1100', '1111'],
  L: ['1100', '1100', '1100', '1100', '1111'],
  T: ['11111', '01110', '01110', '01110', '01110'],
  E: ['11111', '11000', '11110', '11000', '11111'],
};

type Stage = ReturnType<typeof showcase>;
export function lettering(ctx: SetupContext, s: Stage) {
  const font = fontOf(ctx.params.titleFont);
  const title = str(ctx.params.name, '').trim();
  const first = title.split(/\s+/)[0] ?? '';
  const rest = title.slice(first.length).trim();
  const useBlocks = font.family === 'embedded:default' && font.bold && !font.italic
    && !font.underline && !font.strikethrough && !font.outline
    && Array.from(first + rest).every(ch => Object.hasOwn(capitals, ch));
  const make = (text: string, score = false) => {
    const holder = s.group(0, 0, 2);
    if (useBlocks && !score && text) {
      let x = 0;
      const bars: number[][] = [];
      for (const ch of text) {
        const rows = capitals[ch]!;
        for (const [y, row] of rows.entries()) {
          for (const match of row.matchAll(/1+/g)) {
            bars.push([x + match.index! * 4.4, y * 6.2, match[0].length * 4.4]);
          }
        }
        x += rows[0]!.length * 4.4 + 4.4;
      }
      const ink = s.keep(s.quads(bars.length * (font.shadow ? 2 : 1), null));
      holder.add(ink.object);
      bars.forEach(([left, y, width], i) => {
        if (font.shadow) {
          ink.rect(i, left! + 2.8, y! + 3, width!, 6.2);
          ink.color(i, '#08040E');
        }
        const face = i + (font.shadow ? bars.length : 0);
        ink.rect(face, left!, y!, width!, 6.2);
        ink.color(face, '#FFFFFF');
      });
      ink.commit();
      return { holder, width: x - 4.4, opacity: ink.setOpacity };
    }
    // 自选字体和其他文字一律使用当前字形，保持和方头字相同的基线及投影距离。
    const height = score ? 21 : 31;
    const glyph = s.keep(clipGlyph(ctx, {
      text: text || ' ', font, size: height / 7, cells: 2, thicken: font.bold ? 1 : 0, thickenY: 0,
      top: '#FFFFFF', bottom: '#FFFFFF', shadow: font.shadow ? { color: '#08040E', offset: 0.66 } : null,
    }));
    glyph.object.position.set(glyph.width / 2, -height / 2, 0);
    glyph.object.scale.y = height / Math.max(1, glyph.height);
    holder.add(glyph.object);
    holder.visible = !!text;
    return { holder, width: text ? glyph.width : 0, opacity: glyph.setOpacity };
  };
  const a = make(first), b = make(rest), score = make(str(ctx.params.rating, '').trim(), true);
  const gap = rest ? 13 : 0;
  const factor = Math.min(useBlocks ? 1.05 : 1, (279 - gap) / Math.max(1, a.width + b.width));
  a.holder.scale.x = b.holder.scale.x = factor;
  score.holder.scale.x = Math.min(1.13, 54 / Math.max(1, score.width));
  return (frame: number) => {
    const lead = headingAt(frame, 'first'), tail = headingAt(frame, 'rest'), rating = headingAt(frame, 'score');
    a.holder.position.set(-283, 73 - lead.dy, 2);
    b.holder.position.set(-283 + a.width * factor + gap, 73 - tail.dy, 2);
    score.holder.position.set(-279, 106.5 - rating.dy, 2);
    a.opacity(lead.opacity);
    b.opacity(tail.opacity);
    score.opacity(rating.opacity);
  };
}
