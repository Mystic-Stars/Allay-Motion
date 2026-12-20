// C118 字块弹簧。字面、轮廓、侧壁和柔影在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { BASELINE, EXIT_Y, SEG, pose, exitScale, foot, launch, titleFrame } from './layout';
import { letters } from './letters';

const template: TemplateModule = {
  setup(ctx) {
    const { params: p, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const root = new THREE.Group();
    ctx.scene.add(root);
    const k = Math.min(stage.width / 640, stage.height / 360);
    const row = letters(ctx, {
      text: str(p.headline, ''), font: fontOf(p.headlineFont),
      top: rgbOf(p.headlineTop, '#FCB5BF'), bottom: rgbOf(p.headlineBottom, '#E800EC'), side: rgbOf(p.headlineSide, '#350041'),
    });
    const stagger = num(p.stagger, .067), bounce = num(p.bounce, 28);
    root.position.y = k * (180 - EXIT_Y);
    row.group.position.set(-1.5, EXIT_Y - BASELINE + foot, 0);
    root.add(row.group);
    if (typeof p.sound === 'string') ctx.audio.cue(p.sound, timeAtRef(3, win, SEG), { gain: num(p.volume, .32) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const frame = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        root.visible = titleFrame(t, win.duration, stage.fps, frame);
        root.scale.setScalar(k * exitScale(f));
        row.glyphObjects.forEach(({ object, center }, i) => {
          const a = pose(f, i, row.glyphObjects.length, stagger, bounce);
          object.position.set(center * (1 - .085 * Math.max(0, 1 - a.spring)), a.y, 0);
          object.scale.set(a.breadth, a.spring, a.spring);
          object.visible = frame > launch(i, row.glyphObjects.length, stagger) && a.spring > 0;
        });
      },
      dispose() { row.dispose(); },
    };
  },
};
export default template;
