import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { BANNER_SEG, scoreAt } from '../../_lib/src/banner-track';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { makePennant, makePrint } from './cloth';
import { digitCenters, pennantAt } from './motion';

function makeScore(ctx: SetupContext, places: number, fit: number) {
  // 原片投影偏移小于一个字体像素，单独画一次，避免再叠加引擎的默认阴影。
  const { shadow = true, ...font } = fontOf(ctx.params.digitFont);
  const size = 8.05;
  const game = font.family === 'minecraft:default' || font.family === 'embedded:default';
  const group = new ctx.THREE.Group();
  const slots = Array.from({ length: places }, () => {
    const slot = new ctx.THREE.Group();
    group.add(slot);
    const glyphs = Array.from('0123456789', (text) => {
      const options = { text, size, font, align: 'center' as const };
      const face = textAtScale(ctx, { ...options, color: '#FDFDFD' }, fit);
      const shade = shadow ? textAtScale(ctx, { ...options, color: '#000000' }, fit) : null;
      const scale = game ? 1 : Math.min(1, 49 / Math.max(1, face.width), 58 / Math.max(1, face.height));
      face.object.scale.setScalar(scale);
      if (shade) {
        shade.object.scale.setScalar(scale);
        shade.object.position.set(2.35, -2.35, -1);
        slot.add(shade.object);
      }
      slot.add(face.object);
      return { face, shade };
    });
    return { slot, glyphs };
  });
  return {
    group,
    show(value: number, alpha: number) {
      const text = String(value);
      const centers = digitCenters(value);
      slots.forEach(({ slot, glyphs }, index) => {
        slot.visible = index < text.length;
        if (!slot.visible) return;
        const offset = game ? size / 2 : 0;
        slot.position.set(centers[index]! + offset, -offset, 0);
        glyphs.forEach(({ face, shade }, n) => {
          const shown = n === Number(text[index]);
          face.object.visible = shown;
          face.setOpacity(alpha);
          if (shade) {
            shade.object.visible = shown;
            shade.setOpacity(.34 * alpha);
          }
        });
      });
    },
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const start = num(params.start, 0);
    const end = num(params.end, 100);
    const win = overlayWindows(stage.fps, num(params.inDuration, 71 / 60), num(params.hold, 142 / 60), num(params.outDuration, 39 / 60));
    const name = str(params.title, '');
    const print = !name ? await makePrint(ctx) : null;
    const cloth = makePennant(ctx, rgbOf(params.cloth, '#67CC41'), print !== null);
    const root = new THREE.Group();
    const fit = Math.min(3 * num(params.scale, 1), stage.width / 196, stage.height / 335);
    const digits = makeScore(ctx, String(Math.max(start, end)).length, fit);
    root.scale.setScalar(fit);
    root.position.y = stage.height / 2 - 180 * fit;
    root.add(cloth.object, digits.group);
    if (print) root.add(print.object);
    const label = name ? textAtScale(ctx, { text: name, align: 'center', font: fontOf(params.font), size: 2, color: '#FFFFFF' }, fit) : null;
    if (label) {
      label.object.scale.setScalar(Math.min(1, 76 / Math.max(label.width, 1), 42 / Math.max(label.height, 1)));
      root.add(label.object);
    }
    ctx.scene.add(root);
    if (typeof params.sound === 'string') {
      const gain = num(params.volume, .25);
      for (const f of [17, 232]) ctx.audio.cue(params.sound, timeAtRef(f, win, BANNER_SEG), { gain });
      let last = start;
      for (const f of [81, 85, 88, 91, 95, 98, 102, 105, 109, 112, 116, 119, 123, 126, 130, 133, 136, 140, 143, 147, 150, 154]) {
        const value = scoreAt(f, start, end);
        if (value !== last) ctx.audio.cue(params.sound, timeAtRef(f, win, BANNER_SEG), { gain: .45 * gain });
        last = value;
      }
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const pose = pennantAt(refFrameAt(t, win, BANNER_SEG));
        root.visible = pose.visible;
        if (!pose.visible) return;
        root.position.x = (pose.center - 320) * fit;
        cloth.update(pose);
        print?.update(pose);
        const frame = refFrameAt(frameTime(t, stage.fps), win, BANNER_SEG);
        digits.group.position.y = 180 - pose.digitY;
        digits.show(scoreAt(frame, start, end), pose.alpha);
        if (label) {
          label.object.position.set(-.75, 180 - pose.rod - 75.6, 3);
          label.setOpacity(ctx.math.clamp((pose.fold - pose.rod - 135) / 22, 0, 1));
        }
      },
      dispose() {
        cloth.dispose();
        print?.dispose();
      },
    };
  },
};

export default template;
