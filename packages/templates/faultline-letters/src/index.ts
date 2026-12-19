// C110 裂隙铸字。字面与侧墙共用公开光栅，逐字动作按两行各自的起跳点求值。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { extrudedTitle } from '../../_lib/src/extruded-title';
import { CUES, SEG, pose, kickerPose, exitScale, faultWidth, glintX } from './layout';
import { finishRow } from './finish';

const template: TemplateModule = {
  setup(ctx) {
    const { params: p, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const root = new THREE.Group();
    ctx.scene.add(root);
    const unit = Math.min(stage.width / 640, stage.height / 360);
    const depth = num(p.depth, 10);
    const gap = faultWidth(num(p.splitGap, 6));
    const headline = str(p.headline, '').toUpperCase(), kicker = str(p.kicker, '').toUpperCase();
    const headlineFont = fontOf(p.headlineFont), kickerFont = fontOf(p.kickerFont);
    const row0 = extrudedTitle(ctx, {
      text: headline, font: headlineFont, width: 264, height: 41.5, depth,
      top: rgbOf(p.headlineTop, '#FFFFFF'), bottom: rgbOf(p.headlineBottom, '#FDFDFD'), side: rgbOf(p.headlineSide, '#656565'),
      outline: '#060407', rim: .72, gap,
    });
    row0.group.position.set(2, -9.5, 0);
    const row1 = extrudedTitle(ctx, {
      text: kicker, font: kickerFont, width: 132, height: 19.5, depth: depth * .5,
      top: rgbOf(p.kickerTop, '#EF14EF'), bottom: rgbOf(p.kickerBottom, '#E314E2'), side: rgbOf(p.kickerSide, '#690071'),
      outline: '#060407', rim: .4,
    });
    row1.group.position.set(2, 22.5, -35);
    root.add(row0.group, row1.group);
    const glint = { value: 0 };
    // 闭缝交还原始字面。自选字体、细字和中文都保留原笔画比例。
    const heavy = (text: string, font: typeof headlineFont) =>
      /^[A-Z]+$/.test(text) && font.family === 'embedded:default' && font.bold === true;
    finishRow(ctx, row0, unit, glint, 41.5, depth, gap > 0 && heavy(headline, headlineFont), false);
    finishRow(ctx, row1, unit, glint, 19.5, depth * .5, heavy(kicker, kickerFont), true);
    function cue(f: number, key: string, gain: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(f, win, SEG), { gain: num(p[gain], .32) });
    }
    cue(CUES[0], 'sound', 'volume');
    cue(CUES[1], 'secondSound', 'secondVolume');
    cue(CUES[2], 'exitSound', 'exitVolume');
    return {
      duration: win.duration,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const scale = exitScale(f);
        // 第 1 帧需包含整个快门，不能用 t > win.in.start 裁掉一半采样。
        root.visible = Math.min(t, win.duration - t) * stage.fps > .5 && scale > 0;
        root.scale.setScalar(unit * scale);
        glint.value = glintX(f);
        row0.letters.forEach(({ object, center }, i) => {
          const a = pose(f, i, row0.letters.length);
          object.visible = a.scale > 0;
          object.position.set(center + a.x, a.y / Math.cos(.21), 0);
          object.rotation.z = a.roll;
          object.scale.set(a.scale * 1.023, a.stretch, 1);
        });
        row1.letters.forEach(({ object }, i) => {
          const a = kickerPose(f, i, row1.letters.length);
          object.visible = a.scale > 0;
          object.position.y = a.y / Math.cos(.21);
          object.scale.set(a.scale * 1.06, a.scale, 1);
        });
      },
      dispose() { row0.dispose(); row1.dispose(); },
    };
  },
};
export default template;
