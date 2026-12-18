// C159 首次发现签（docs/templates/first-sighting.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { softRectTexture } from '../../_lib/src/soft-texture';
const template: TemplateModule = {
  setup(ctx) {
    const {
      params,
      stage
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    const line = str(params.line, '#FFFFFF');
    const ink = str(params.ink, '#FA50FC');
    const glow = num(params.glow, .12);
    const tex = softRectTexture(ctx, .36);
    const haze = gui.quads(4, tex, -1);
    const rules = gui.quads(3, null);
    const label = (key: string, align: 'left' | 'center', x: number, y: number, max: number) => {
      const t = ctx.text.create({
        text: str(params[key], ''),
        size: 1.7,
        font: fontOf(params.font),
        color: line,
        align,
        shadow: true
      });
      gui.put(t.object, x, y, 1);
      const sx = Math.min(key === 'location' ? 1.0 : 1.15, max / Math.max(1, t.width));
      return {
        t,
        sx,
        width: t.width * sx
      };
    };
    const top = label('notice', 'center', 1, -34, 180);
    const bottom = label('location', 'left', -207, 36, 220);
    const letters = [...str(params.title, '')].map(text => {
      const t = clipGlyph(ctx, {
        text, size: 3, font: fontOf(params.titleFont), top: ink, bottom: ink,
        shadow: { color: '#4D1255', offset: 1 / 3 }
      });
      gui.put(t.object, 0, 0, 2);
      return {
        t,
        w: text.trim() ? t.width + 3 : 12
      };
    });
    const total = letters.reduce((n, l) => n + l.w, 0);
    const sx = Math.min(1.7, 420 / Math.max(1, total));
    function rule(i: number, x: number, y: number, w: number) {
      rules.rect(i, x, y - 2.5, w, 5);
      rules.color(i, line);
      haze.rect(i, x - w * .15, y - 25, w * 1.3, 50);
      haze.color(i, line, w > 1 ? glow * .54 : 0);
    }
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible;
        top.t.object.scale.set(top.sx * p.label, p.label, 1);
        top.t.setOpacity(p.alpha);
        const gap = (top.width / 2 + 6) * p.label;
        const span = Math.max(0, p.top - gap);
        rule(0, 1 - gap - span, -32.5, span);
        rule(1, 1 + gap, -32.5, span);
        bottom.t.object.scale.set(bottom.sx, 1, 1);
        bottom.t.setOpacity(p.alpha * p.labelAlpha);
        rule(2, -201 + bottom.width, 36.5, (410 - bottom.width) * p.bottom);
        let x = -total / 2;
        for (const [i, {
          t: letter,
          w
        }] of letters.entries()) {
          const v = pose(f, i / Math.max(1, letters.length - 1));
          letter.object.position.set(1 + (x + w / 2) * sx * p.spread, -3 - 9 * (1 - v.pop), 2);
          letter.object.scale.set(sx * v.pop, v.pop * 1.04, 1);
          letter.object.visible = v.pop > 0;
          letter.setOpacity(p.alpha);
          x += w;
        }
        haze.rect(3, -total * sx * p.spread * .65, -30, total * sx * p.spread * 1.3, 62);
        haze.color(3, ink, glow * p.spread * .82);
        rules.setOpacity(p.alpha);
        haze.setOpacity(p.alpha);
        haze.commit();
        rules.commit();
      },
      dispose() {
        for (const { t } of letters) t.dispose();
        rules.dispose();
        haze.dispose();
        tex.dispose();
      }
    };
  }
};
export default template;
