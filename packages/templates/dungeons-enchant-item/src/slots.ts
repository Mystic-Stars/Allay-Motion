// D017 候选花瓣、已学图标和空槽。图标按符号共用，允许逐种换成自己的图片。
import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { emptySlotTexture, enchantIconTexture, pointPetalTexture, type EnchantSymbol } from '../../_lib/src/dungeons/enchant';
import { str, type Gui } from '../../_lib/src/gui-kit';
import { centered, type Palette } from './effects';
import { CARD, petalCenter, RADIUS, slotCenter, type EnchantFrame, type Plan, type Point } from './timeline';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

export function label(ctx: SetupContext, gui: Gui, text: string, font: FontStyle, size: number, color: string,
  x: number, y: number, width: number, align: 'left' | 'center' | 'right' = 'center') {
  const row = ctx.text.create({
    text: [...text.replace(/\s+/g, ' ').trim()].slice(0, 64).join(''),
    font, color, size: size * gui.unit, align,
  });
  row.object.scale.setScalar(Math.min(1, width * gui.unit / Math.max(1, row.width), 10 * size * gui.unit / Math.max(1, row.height)));
  gui.put(row.object, x, y, 12);
  return row;
}

function aspectOf(tex: Texture) {
  const image = tex.image as { width?: number; height?: number } | undefined;
  const aspect = (image?.width ?? 1) / (image?.height || 1);
  return Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
}

export async function createFlowers(ctx: SetupContext, gui: Gui, plan: Plan, palette: Palette, body: FontStyle) {
  const own = new Set<Texture>();
  const icons = new Map<EnchantSymbol, Texture>();
  const needed = new Set<EnchantSymbol>();
  for (const slot of plan.slots) {
    if (slot.kind === 'chosen') needed.add(slot.entry.symbol);
    if (slot.kind === 'options') {
      for (const entry of slot.options) if (entry) needed.add(entry.symbol);
    }
  }
  await Promise.all([...needed].map(async (symbol) => {
    const id = str(ctx.params[symbol + 'Icon'], '');
    const image = id ? await ctx.resources.texture(id, { optional: true, filter: 'linear' }) : null;
    if (image) icons.set(symbol, image);
    else {
      const generated = enchantIconTexture(ctx, symbol, 144);
      own.add(generated);
      icons.set(symbol, generated);
    }
  }));
  const empty = emptySlotTexture(ctx, 192);
  const point = pointPetalTexture(ctx, 104);
  own.add(empty);
  own.add(point);
  const pictures = new Map<Texture, { batch: ReturnType<Gui['quads']>; next: number }>();
  const motions: Array<(frame: EnchantFrame) => void> = [];
  const heading = { ...body, bold: true };

  function stamp(texture: Texture) {
    let batch = pictures.get(texture);
    if (!batch) {
      batch = { batch: gui.quads(13, texture, own.has(texture) ? 6 : 7), next: 0 };
      pictures.set(texture, batch);
    }
    const q = batch.batch;
    const index = batch.next++;
    const aspect = aspectOf(texture);
    return (p: Point, radius: number, opacity: number) => {
      if (own.has(texture)) centered(q, index, p, radius * 2);
      else {
        // 用户图保持比例，按外接框放进菱形的内接矩形。
        const half = radius * 0.94 / (1 + aspect);
        q.rect(index, p.x - half * aspect, p.y - half, 2 * half * aspect, 2 * half);
      }
      q.color(index, '#ffffff', opacity);
    };
  }
  function symbolStamp(symbol: EnchantSymbol) {
    const icon = icons.get(symbol)!;
    const graphic = stamp(icon);
    if (own.has(icon)) return graphic;
    const base = stamp(empty);
    return (p: Point, radius: number, opacity: number) => {
      base(p, radius, opacity);
      graphic(p, radius, opacity);
    };
  }

  plan.slots.forEach((slot, i) => {
    const target = slotCenter(i);
    const active = i === plan.choose && plan.entry !== null;
    if (slot.kind === 'empty') {
      stamp(empty)(target, RADIUS.empty, 1);
      return;
    }
    if (slot.kind === 'chosen') {
      const draw = symbolStamp(slot.entry.symbol);
      motions.push((frame) => draw(target, RADIUS.chosen * (active ? 1 + 0.09 * (1 - frame.burst) : 1), 1));
      label(ctx, gui, slot.entry.name, heading, 2.9, '#ffffff', target.x, CARD.slots.labelY, 275);
      return;
    }

    const top = stamp(point);
    const petal = petalCenter(i, 0);
    motions.push((frame) => {
      const u = active ? frame.collapse : 0;
      top(petal, RADIUS.petal * (1 - u), 1 - u);
    });
    slot.options.forEach((entry, j) => {
      if (!entry) return;
      const draw = symbolStamp(entry.symbol);
      const start = petalCenter(i, j + 1);
      motions.push((frame) => {
        const u = active ? frame.collapse : 0;
        if (!active || j !== plan.candidate) {
          draw(start, RADIUS.petal * (1 - u), (1 - u) * (active ? 1 - 0.48 * frame.focus : 1));
          return;
        }
        const p = { x: start.x + u * (target.x - start.x), y: start.y + u * (target.y - start.y) };
        const radius = RADIUS.petal + (RADIUS.chosen - RADIUS.petal) * u;
        draw(p, radius * (1 + 0.09 * (1 - frame.burst)), 1);
      });
    });
    const pending = label(ctx, gui, str(ctx.params.emptyLabel, ''), heading, 2.85, palette.violet, target.x, CARD.slots.labelY, 275);
    if (active && plan.entry) {
      const applied = label(ctx, gui, plan.entry.name, heading, 2.9, '#ffffff', target.x, CARD.slots.labelY, 275);
      motions.push((frame) => {
        pending.object.visible = frame.level === 0;
        applied.object.visible = frame.level > 0;
      });
    }
  });

  if (plan.entry) symbolStamp(plan.entry.symbol)({ x: 132, y: 790 }, 75, 1);
  return {
    update(frame: EnchantFrame) {
      for (const move of motions) move(frame);
      for (const q of pictures.values()) q.batch.commit();
    },
    dispose() {
      for (const q of pictures.values()) q.batch.dispose();
      for (const tex of own) tex.dispose();
    },
  };
}
