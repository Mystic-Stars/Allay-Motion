import type { TemplateModule } from '@allay/template-sdk';
import { playerHead } from './player-head';
import { createGui, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { paper } from './paper';
import { member } from './member';
import { paperVisible, SEG, pose, trailPoint, framing } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const sheet = await paper(ctx);
    const { u, unit, terrain } = sheet;
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(unit);
    const extra = Math.max(0, stage.height / (2 * unit) - 180);
    function cue(frame: number, key: string, volume: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(frame, win, SEG), { gain: num(p[volume], .3) });
    }
    cue(22, 'sound', 'volume');
    cue(114, 'markSound', 'markVolume');
    cue(128, 'lastSound', 'lastVolume');
    const delay = num(p.delay, 0);
    const offset = (num(p.meetX, .5) - .5) * 80;
    const slots = Array.from({ length: num(p.count, 9) }, (_, i) => i);
    if (p.showCompanion === true) slots.push(9);
    const members = await Promise.all(slots.map(async index => {
      const id = str(p[index === 9 ? 'companion' : 'avatar' + (index + 1)], '').trim();
      const tex = id ? await ctx.resources.texture(id, { optional: true }) : null;
      if (!tex) {
        // 第十槽是队标，缺图时也不替换成队员。
        const head = index === 9 ? null : await playerHead(ctx, 8);
        if (!head) return member(gui, index);
        gui.root.add(head);
        return { object: head, dispose() { gui.root.remove(head); } };
      }
      const tile = gui.quads(1, tex, 1);
      tile.rect(0, -4, -4, 8, 8);
      tile.commit();
      return tile;
    }));
    return {
      duration: win.duration,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        gui.root.visible = sheet.mesh.visible = paperVisible(f) && Math.min(t, win.duration - t) * stage.fps > .5;
        const a = pose(f);
        const paperY = a.y + extra * Math.max(0, (a.y - 45) / 280);
        const camera = framing(a, !!terrain);
        u.uZoom.value = camera.zoom;
        u.uPan.value.set(camera.x, paperY);
        u.uNorth.value = camera.y;
        gui.root.position.y = -unit * paperY;
        members.forEach(({ object }, i) => {
          const point = trailPoint(f, slots[i]!, delay, offset);
          object.position.set(point.x, -point.y, 1 + i * .01);
          object.rotation.z = -point.angle;
          object.scale.setScalar(29 / 8);
        });
      },
      dispose() {
        for (const icon of members) icon.dispose();
        sheet.dispose();
      },
    };
  },
};
export default template;
