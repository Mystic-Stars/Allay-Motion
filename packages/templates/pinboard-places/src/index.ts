// C272 地点图钉板，舞台按 640 × 360 保持比例。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { pinboardPaper } from './paper';
import { SEG, contact, pageVisible, pose, pinLabels, pinDrop, pinAlpha } from './layout';

const palette = ['#FBD737', '#FCFCFB', '#0DF600', '#F60000', '#00C3F9'];

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const sheet = await pinboardPaper(ctx);
    const { pan, unit } = sheet;
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(unit);
    const extra = Math.max(0, stage.height / (2 * unit) - 180);
    const count = num(p.count, 5);
    function cue(frame: number, key: string, volume: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(frame, win, SEG), { gain: num(p[volume], .3) });
    }
    cue(13, 'sound', 'volume');
    cue(contact(0), 'markSound', 'markVolume');
    if (count > 1) cue(contact(count - 1), 'markSound', 'markVolume');
    cue(256, 'lastSound', 'lastVolume');
    const pins = Array.from({ length: count }, (_, i) => ({
      x: (num(p['x' + (i + 1)], .5) - .5) * 470,
      y: (num(p['y' + (i + 1)], .5) - .5) * 289,
    }));
    const labels = pinLabels(pins).map((slot, i) => {
      const pin = pins[i]!;
      const text = ctx.text.create({ text: str(p['name' + (i + 1)], ''), size: 1.1, align: 'center', color: '#EEEEEE', font: fontOf(p.font) });
      // 用五处静止字形的墨迹范围拟合，保留字高，短边补半格字面留白。
      const width = text.width * .953;
      const scale = Math.min(1, 86 / Math.max(1, width), 11 / Math.max(1, text.height));
      text.object.scale.set(.953 * scale, scale, 1);
      gui.put(text.object, slot.x + .55 * scale, slot.y, 4);
      const baseline = slot.y + .48 * scale;
      const marker = gui.quads(6, null, 1);
      const black = '#000000';
      // 各段不相互覆盖，淡入期间不会因同一处混合两次而出现深色重边。
      function rect(j: number, x: number, y: number, w: number, h: number, color: string, opacity = 1) {
        marker.rect(j, x - w / 2, y - h / 2, w, h);
        marker.color(j, color, opacity);
      }
      rect(0, pin.x, pin.y - 11, 22, 4, black);
      rect(1, pin.x - 5.4, pin.y, 3.6, 18, black);
      rect(2, pin.x + 5.4, pin.y, 3.6, 18, black);
      rect(3, pin.x, pin.y, 7.2, 18, palette[i]!);
      rect(4, pin.x, pin.y + 12.6, 7.2, 7.2, black);
      if (text.width) rect(5, slot.x, slot.y, width * scale + 8, 12, black, .96);
      else marker.hide(5);
      marker.commit();
      return { text, marker, baseline };
    });
    return {
      duration: win.duration,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const frame = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        gui.root.visible = sheet.mesh.visible = pageVisible(frame) && Math.min(t, win.duration - t) * stage.fps > .5;
        const { y } = pose(f);
        const paperY = y + extra * Math.max(0, (y - 45) / 280);
        pan.value = paperY;
        gui.root.position.y = -unit * paperY;
        labels.forEach(({ text, marker, baseline }, i) => {
          const dy = pinDrop(f, i);
          const alpha = pinAlpha(f, i);
          marker.object.position.y = -dy;
          marker.setOpacity(alpha);
          text.object.position.y = -baseline - dy;
          text.setOpacity(alpha);
        });
      },
      dispose() {
        for (const { marker } of labels) marker.dispose();
        sheet.dispose();
      },
    };
  },
};
export default template;
