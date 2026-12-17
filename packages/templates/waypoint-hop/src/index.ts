import type { TemplateModule } from '@allay/template-sdk';
import { playerHead } from './player-head';
import { createGui, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { paper } from './paper';
import { CUES, SEG, pose, waypoint, paperY } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const sheet = await paper(ctx);
    const { u, unit } = sheet;
    const gui = createGui(ctx, 1);
    function cue(frame: number, key: string, volume: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(frame, win, SEG), { gain: num(p[volume], .3) });
    }
    cue(CUES[0], 'sound', 'volume');
    cue(CUES[1], 'markSound', 'markVolume');
    cue(CUES[2], 'lastSound', 'lastVolume');
    const endX = (num(p.endX, .7) - .5) * 360;
    const endY = (num(p.endY, .548) - .5) * 210;
    const id = str(p.avatar, '').trim();
    const custom = id ? await ctx.resources.texture(id, { optional: true }) : null;
    const head = custom ? null : await playerHead(ctx, 50);
    const face = head ? null : gui.quads(1, custom, 4);
    if (head) {
      head.position.z = 4;
      gui.root.add(head);
    }
    if (face) {
      face.rect(0, -25, -25, 50, 50);
      if (!custom) face.color(0, '#56372E');
      face.commit();
    }
    const marker = gui.quads(26, null, 2);
    for (let i = 0; i < 5; i++) {
      marker.rect(i, -25 - i, -24 - i, 50 + i * 2, 51 + i * 2);
      marker.color(i, '#120D09', .14);
    }
    for (let i = 0; i < 10; i++) {
      marker.rect(i + 5, i - 12, 25 + i, 24 - i * 2, 1);
      marker.color(i + 5, '#650000');
      marker.rect(i + 15, i - 9, 25 + i, Math.max(0, 18 - 2 * i), 1);
      marker.color(i + 15, i < 3 ? '#9F0000' : '#E40809');
    }
    // 第 142 帧尖端的暗红外沿仍有四像素宽，几何锚点位于这条边的上沿。
    marker.rect(25, -2, 35, 4, 1.5);
    marker.color(25, '#650000');
    marker.commit();
    return {
      duration: win.duration,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const a = pose(f);
        const y = paperY(a.y, stage.height / (2 * unit));
        sheet.mesh.visible = t > win.in.start && t < win.out.end;
        u.uCenter.value.set(a.x, y);
        u.uScale.value = a.scale;
        u.uZoom.value = a.zoom;
        const point = waypoint(a.t, endX, endY);
        gui.root.visible = sheet.mesh.visible;
        gui.root.scale.setScalar(unit * a.scale * point.size / 50);
        gui.root.position.set(unit * (a.x + point.x * a.scale), -unit * (y + point.y * a.scale), 0);
        gui.root.rotation.z = -a.angle;
      },
      dispose() { marker.dispose(); face?.dispose(); sheet.dispose(); },
    };
  },
};
export default template;
