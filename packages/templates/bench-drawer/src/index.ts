import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { drawerAt, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const gui = createGui(ctx, 1);
    const drawer = bool(params.drawer, false);
    const right = params.handleSide === 'right';
    const travel = num(params.travel, 68);
    const fit = Math.min(3 * num(params.scale, 1), stage.width / (drawer ? 358 : 240), stage.height / 246);
    const ink = gui.quads(60, null, -40);
    const { rect, slot } = recipeInk(ink);
    const shadow = gui.quads(9, null, -45);
    for (let i = 0; i < 9; i++) {
      shadow.rect(i, -86 - i, -91 - i, 172 + i * 2, 186 + i * 2);
      shadow.color(i, '#000000', 0.09 - i * 0.01);
    }
    shadow.commit();
    if (drawer) {
      const x = drawerAt(17, 17, drawer, right, travel).handle;
      rect(x - 8, -24, 16, 48, '#171717');
      rect(x - 6, -21, 12, 42, '#888888');
      rect(x - 4, -19, 8, 36, '#D6D6D6');
    }
    rect(-86, -90, 172, 180, '#090909');
    rect(-83, -93, 166, 186, '#090909');
    rect(-83, -88, 166, 175, '#FFFFFF');
    rect(-80, -90, 160, 180, '#FFFFFF');
    rect(-78, -85, 161, 172, '#595959');
    rect(-78, -85, 158, 175, '#595959');
    rect(-78, -85, 156, 170, '#C4C4C4');
    const heading = str(params.heading, '').trim();
    if (heading) {
      const text = ctx.text.create({ text: heading, font: fontOf(params.headingFont), align: 'left', size: 2.08, color: '#404040' });
      text.object.scale.setScalar(Math.min(1, 125 / Math.max(1, text.width)));
      gui.put(text.object, -62, -65, 1);
    }
    const cells = await Promise.all(Array.from({ length: 9 }, (_, i) => {
      const x = (i % 3 - 1) * 41.5, y = (Math.floor(i / 3) - 1) * 41.5 + 11;
      slot(x, y, 41.5, 2.35, '#888888');
      return recipePiece(ctx, gui, i === 8 ? 'result' : `part${i + 1}`, x, y, 37);
    }));
    ink.commit();
    for (const f of [8, 190]) clock.cue(f, 'moveSound', 'moveVolume');
    for (const f of [17, 26]) clock.cue(f + (drawer ? 10 : 0), 'fillSound', 'fillVolume');
    clock.cue(drawer ? 42 : 32);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = drawerAt(f, frame, drawer, right, travel);
        gui.root.visible = visible && p.visible;
        gui.root.scale.setScalar(p.scale * fit);
        gui.root.position.set(p.x * fit, -p.y * fit, 0);
        gui.root.rotation.z = p.angle;
        cells.forEach((cell, i) => cell.pose(i < p.count ? 1 : 0));
      },
      dispose() { ink.dispose(); shadow.dispose(); },
    };
  },
};
export default template;
