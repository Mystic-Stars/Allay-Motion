// C159 的三层共用参考时钟。字形仅在 setup 从运行时字体取得。
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose, titleRow } from './layout';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { headingGlyph } from './heading';
import { softRectTexture } from '../../_lib/src/soft-texture';

const template: TemplateModule = {
  setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1));
    const line = str(params.line, '#FFFFFF');
    const ink = str(params.ink, '#FA50FC');
    const glow = num(params.glow, .12);
    const tex = softRectTexture(ctx, .36);
    const haze = gui.quads(4, tex, -1);
    const rules = gui.quads(3, null);
    const label = (key: 'notice' | 'location', x: number, y: number) => {
      const text = str(params[key], '').trim();
      const notice = key === 'notice';
      const t = ctx.text.create({
        text: text || ' ', size: notice ? 1.7 : 1.6, font: fontOf(params.font),
        color: line, align: notice ? 'center' : 'left',
      });
      gui.put(t.object, x, y, 1);
      const sx = Math.min(notice ? 1.05 : 1.06, (notice ? 180 : 220) / Math.max(1, t.width));
      return { t, sx, width: text ? t.width * sx : 0 };
    };
    const top = label('notice', 3.2, -32.9);
    const bottom = label('location', -206.7, 37.1);
    const font = fontOf(params.titleFont);
    const chars = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params.title, '').trim());
    const letters = Array.from(chars, ({ segment }) => {
      if (!segment.trim()) return null;
      const compact = /^[A-Z]$/.test(segment) && (font.family === 'embedded:default' || font.family === 'minecraft:default');
      const bitmap = ctx.text.rasterize({ text: segment, size: 4, cells: compact ? 1 : 2, font });
      const glyph = headingGlyph(ctx, bitmap, compact, ink);
      if (glyph) gui.put(glyph.object, 0, 0, 2);
      return glyph;
    });
    const widths = letters.map(g => g?.width ?? 5.4);
    function rule(i: number, x: number, y: number, w: number) {
      rules.rect(i, x, y - 2.8, w, 5.6);
      rules.color(i, line);
      haze.rect(i, x - w * .15, y - 25, w * 1.3, 50);
      haze.color(i, line, w > 1 ? glow * .54 : 0);
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible && p.alpha > 0;
        top.t.object.scale.set(top.sx * p.label, p.label, 1);
        top.t.setOpacity(p.alpha);
        const gap = top.width ? (top.width / 2 + 5.8) * p.label : 0;
        const center = top.width ? 2.5 : 1.5;
        rule(0, 1.5 - p.top, -32.7, Math.max(0, p.top + center - 1.5 - gap));
        rule(1, center + gap, -32.7, Math.max(0, p.top - center + 1.5 - gap));
        bottom.t.object.scale.set(bottom.sx, 1, 1);
        bottom.t.setOpacity(p.alpha * p.labelAlpha);
        const start = -202.7 + bottom.width;
        rule(2, start, 36.8, bottom.width ? (210 - start) * p.bottom : 0);
        const row = titleRow(f, widths);
        letters.forEach((letter, i) => {
          if (!letter) return;
          const g = row[i]!;
          letter.object.position.set(g.x - 320, 180 - g.baseline, 2);
          letter.object.scale.set(g.sx, g.sy, 1);
          letter.object.visible = g.sy > 0;
          letter.opacity(p.alpha);
        });
        const width = Math.min(417, widths.reduce((a, w) => a + w + 3.9, 0)) * p.spread;
        haze.rect(3, p.center - 320 - width * .65, -36, width * 1.3, 74);
        haze.color(3, ink, glow * p.spread * .77);
        rules.setOpacity(p.alpha);
        haze.setOpacity(p.alpha);
        haze.commit();
        rules.commit();
      },
      dispose() {
        for (const letter of letters) letter?.dispose();
        rules.dispose();
        haze.dispose();
        tex.dispose();
        ctx.scene.remove(gui.root);
      },
    };
  },
};
export default template;
