// C240 岛城头像环。纸面与头像共用镜头，所有坐标以 640 × 360 为准。
import type { TemplateModule } from '@allay/template-sdk';
import { playerHead } from './player-head';
import { createGui, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { flatPaper } from '../../_lib/src/flat-paper';
import { townMap } from './terrain';
import { SEG, pose, portraitPose, firstFrame } from './layout';
import { portraitSkin } from './portrait';

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const sheet = await flatPaper(ctx, townMap);
    const { u, unit, terrain } = sheet;
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(unit);
    const extra = Math.max(0, stage.height / (2 * unit) - 180);
    const count = num(p.depots, 14);
    const radius = num(p.radius, 96);
    function cue(frame: number, key: string, volume: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(frame, win, SEG), { gain: num(p[volume], .3) });
    }
    cue(16, 'sound', 'volume');
    // 偶数序号头像旋正前，提示音与第 38、48、58、68 帧等声峰对齐。
    for (let i = 0; i < count; i += 2) cue(firstFrame(i) + 12, 'markSound', 'markVolume');
    cue(259, 'lastSound', 'lastVolume');
    const icons = await Promise.all(Array.from({ length: count }, async (_, i) => {
      const id = str(p['avatar' + (i + 1)], '').trim();
      const image = id ? await ctx.resources.texture(id, { optional: true }) : null;
      if (!image) {
        const skin = await portraitSkin(ctx, i);
        const head = await playerHead(ctx, 8, skin) ?? new ctx.THREE.Group();
        gui.root.add(head);
        return { object: head, dispose() { gui.root.remove(head); } };
      }
      const quad = gui.quads(1, image, 1);
      quad.rect(0, -4, -4, 8, 8);
      quad.commit();
      return quad;
    }));
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const a = pose(f);
        gui.root.visible = sheet.mesh.visible = a.visible && t > win.in.start && t < win.out.end;
        const paperY = a.y + extra * Math.max(0, (a.y - 45) / 280);
        if (terrain) u.uZoom.value = a.zoom;
        u.uPan.value.y = paperY;
        gui.root.position.y = -unit * paperY;
        icons.forEach(({ object }, i) => {
          const pin = portraitPose(f, i, count, radius, terrain ? a.zoom / 1.015 : 1);
          object.visible = pin.side > 0;
          object.position.set(pin.x, -pin.y, 1 + i * .01);
          object.rotation.z = pin.angle;
          object.scale.setScalar(pin.side / 8);
        });
      },
      dispose() {
        for (const icon of icons) icon.dispose();
        sheet.dispose();
      },
    };
  },
};
export default template;
