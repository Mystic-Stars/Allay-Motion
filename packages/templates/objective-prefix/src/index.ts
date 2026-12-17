import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { glyphAt, heading, SEG, starts } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { scene, stage, params, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const action = str(params.action, '').trim();
    const prefix = heading(str(params.prefix, ''), action, params.colon === true);
    const step = num(params.charStep, 0.04);
    const root = new THREE.Group();
    root.position.set(-stage.width * 0.447, stage.height * 0.411, 0);
    scene.add(root);
    const scale = 3 * num(params.scale, 1);
    const wrap = Math.max(190, stage.width * 0.81 / scale);
    let width = 1, y = 0;
    const letters = [prefix, action].flatMap((line, row) => {
      const second = row === 1;
      const font = { ...fontOf(second ? params.actionFont : params.font), bold: true };
      const sx = second ? 1.76 : 2.29;
      let x = 0;
      return starts(line, step, second).flatMap(({ text, start }) => {
        if (!text.trim()) {
          if (text.includes('\n')) { x = 0; y -= 28; }
          else x += 4 * sx;
          return [];
        }
        const glyph = ctx.text.create({ text, size: 1, font, align: 'left', color: second ? '#FFDB45' : '#FFFFFF' });
        const advance = glyph.width * sx;
        if (x && x + advance > wrap) { x = 0; y -= 28; }
        const letter = { glyph, x, y: y - (second && prefix ? 28 : 0), start, second, sx };
        root.add(glyph.object);
        x += advance;
        width = Math.max(width, x);
        return [letter];
      });
    });
    root.scale.setScalar(Math.min(scale, stage.width * 0.82 / width, stage.height * 0.8 / (60 - y)));
    if (typeof params.sound === 'string') {
      const peaks = [...(prefix ? [11, 328] : []), ...(action ? [19, 318] : [])];
      for (const f of peaks.sort((a, b) => a - b)) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) * (f > 300 ? 0.67 : 1) });
      }
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        for (const { glyph, x, y, start, second, sx } of letters) {
          const pose = glyphAt(f, start, second);
          glyph.object.visible = pose.y > 0;
          glyph.object.position.set(x * pose.x, y + pose.lift, 0);
          glyph.object.scale.set(sx * pose.x, (second ? 2.12 : 2.62) * pose.y, 1);
        }
      },
    };
  },
};
export default template;
