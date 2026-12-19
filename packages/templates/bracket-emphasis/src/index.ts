import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, character, lineWidth, sample, strokeAt } from './layout';

function makeLine(ctx: SetupContext, key: string, index: number, color: string) {
  const text = str(ctx.params[key], '').trim();
  const font = fontOf(ctx.params.font);
  const zoom = Math.min(ctx.stage.width / 640, ctx.stage.height / 360);
  const segments = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text);
  let cursor = 0;
  const letters = Array.from(segments, ({ segment }) => {
    if (!segment.trim()) {
      cursor += 2.4;
      return null;
    }
    const glyph = textAtScale(ctx, { text: segment, size: 2, font, align: 'left', color }, zoom * 1.25);
    const width = glyph.width / 2;
    const x = cursor + width / 2;
    cursor += width;
    return { glyph, x, width };
  }).filter(letter => letter !== null);
  const end = Math.max(0, cursor - 1);
  const width = lineWidth(end, 320, 154);
  const unit = width / Math.max(1, end);
  return { letters, width, unit, index };
}

const template: TemplateModule = {
  setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const frame of CUES) clock.cue(frame);
    const accent = rgbOf(params.accent, '#F24DE5');
    const stroke = num(params.lineWidth, 3);
    const keywordOnly = bool(params.keywordOnly, false);
    const unit = Math.min(stage.width / 640, stage.height / 360);
    const gui = createGui(ctx, unit);
    const layer = ctx.compositions.create();
    layer.scene.add(gui.root);
    ctx.scene.add(layer.object);
    gui.root.position.set(-stage.width / 2 + 10 * unit, stage.height / 2, 0);
    const lines = ['lead', 'word', 'tail'].map((key, i) => makeLine(ctx, key, i, i ? '#FFFFFF' : accent));
    const framed = new ctx.THREE.Group();
    gui.root.add(framed);
    for (const line of lines) {
      // 仅框选关键词时，上下两行仍然显示在框外。
      const parent = keywordOnly && line.index !== 1 ? gui.root : framed;
      for (const { glyph } of line.letters) parent.add(glyph.object);
    }
    const span = keywordOnly ? lines[1]!.width : Math.max(...lines.map(l => l.width));
    const width = span + 31;
    const height = keywordOnly ? 34 : 105;
    const clip = ctx.clip(framed, { x: 0, y: 0, width: 0, height: 0 });
    const panel = gui.quads(1, null);
    panel.color(0, '#000000', .806);
    const border = gui.quads(5, null, .1);
    for (let i = 0; i < 5; i++) border.color(i, accent);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const state = sample(f);
        layer.object.visible = visible && state.visible && span > 0;
        if (!layer.object.visible) return;
        layer.setOpacity(state.fade);
        const y = (keywordOnly ? 35 : 0) + state.y;
        clip.setRect(gui.root.position.x + width * unit / 2, gui.root.position.y - (y + height / 2) * unit,
          (width - stroke * 2) * unit, (height - stroke * 2) * unit);
        const scale = width / 351;
        panel.rect(0, state.inset * scale, y + 7, 338 * scale * state.panel, height - 14.5);
        panel.commit();
        const first = strokeAt(state.tail, state.head, 351);
        const right = strokeAt(0, state.head - 351, 105);
        const bottom = strokeAt(0, state.head - 456, 351);
        const left = strokeAt(0, state.head - 807, 105);
        const last = strokeAt(0, state.head - 912, 351);
        border.rect(0, first.start * width, y, first.size * width, stroke);
        border.rect(1, width - stroke, y, stroke, right.size * height);
        border.rect(2, width * (1 - bottom.size), y + height - stroke, bottom.size * width, stroke);
        border.rect(3, 0, y + height * (1 - left.size), stroke, left.size * height);
        border.rect(4, 0, y, last.size * width, stroke);
        border.commit();
        for (const line of lines) {
          for (const { glyph, x, width: advance } of line.letters) {
            const progress = (x - advance / 2) * line.unit / Math.max(1, line.width);
            const { scale: size, lift } = character(f, line.index, progress);
            glyph.object.visible = size > 0;
            const pos = 15 + (x - advance * size / 2) * line.unit;
            glyph.object.position.set(pos * unit, -(37.5 + 26.6 * line.index + lift) * unit, .2);
            glyph.object.scale.set(size * unit * line.unit / 2, size * unit * 1.09, 1);
          }
        }
      },
      dispose() {
        layer.dispose();
      },
    };
  },
};

export default template;
