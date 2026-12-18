// C209 带说明的标本（docs/templates/captioned-specimen.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock, recipeInk } from '../../_lib/src/recipe-grid';
import { CUES, SEG, letterScale, pose } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    const description = new THREE.Group();
    gui.root.add(description);
    const panel = gui.quads(3, null, -120);
    const { rect } = recipeInk(panel);
    rect(-1, -48, 202, 97, '#100013');
    rect(0, -47, 200, 95, str(params.border, '#260352'));
    rect(4, -43, 192, 87, str(params.fill, '#140217'));
    panel.commit();
    description.add(panel.object);
    const handle = await ctx.resources.item(str(params.item, ''), { optional: true });
    const icon = handle?.single({ view: 'gui', glint: params.glint === true }) ?? ctx.text.create({
      text: '?', size: .08, align: 'center'
    }).object;
    gui.root.add(icon);
    const lines = ['title', 'first', 'second'].map((key, i) => {
      const letters = [...str(params[key], '')].map(text => {
        const t = ctx.text.create({
          text,
          size: i ? 2.14 : 2.88,
          font: fontOf(i ? params.font : params.bold),
          color: i ? '#FFFAFF' : str(params.titleColor, '#F542FD'),
          shadow: true
        });
        description.add(t.object);
        return { t, w: text.trim() ? t.width + .5 : 6 };
      });
      const w = letters.reduce((s, l) => s + l.w, 0);
      const sx = Math.min(1.4, [151, 107, 114][i]! / Math.max(1, w));
      let x = i ? 23 : 18;
      for (const letter of letters) {
        letter.t.object.position.set(x, 0, 30);
        x += sx * letter.w;
      }
      return { letters, sx, i };
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible;
        icon.visible = p.size > 0;
        icon.position.set(p.tip - 320 - 74.5 * p.size, 2 * p.size, 0);
        icon.scale.set(170 * p.size, 178 * p.size, 170 * p.size);
        description.visible = p.panel > 0;
        description.position.set(p.x - 320, 180 - p.y, 0);
        description.scale.setScalar(p.panel);
        for (const { letters, sx, i } of lines) {
          for (const [j, { t: letter }] of letters.entries()) {
            const k = letterScale(f, i, j, letters.length);
            letter.object.visible = k > 0;
            letter.object.scale.set(sx * k, k, 1);
            letter.object.position.y = [21, -4, -26.5][i]! - (i ? 7 : 9) * (1 - k);
          }
        }
      },
      dispose() { panel.dispose(); }
    };
  }
};
export default template;
