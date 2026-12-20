// C122 侧铸浮字。字面弹跳时侧墙保持厚度，整行收束才一起退远。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { SEG, castFrame, letterSlots, pose, sideDepth } from './layout';
import { castGlyph, castMaterial } from './letters';

const template: TemplateModule = {
  setup(ctx) {
    const { params: p, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const root = new THREE.Group();
    ctx.scene.add(root);
    const fit = Math.min(stage.width / 640, stage.height / 360);
    root.scale.setScalar(fit);
    const slant = num(p.slant, 14);
    const angle = slant * Math.PI / 180;
    const depth = sideDepth(num(p.depth, 15), slant);
    const projection = depth * (.79 * Math.cos(angle) + Math.sin(angle));
    const font = fontOf(p.headlineFont);
    const top = new THREE.Color(rgbOf(p.headlineTop, '#E8FF9C'));
    const bottom = new THREE.Color(rgbOf(p.headlineBottom, '#60FF13'));
    const side = new THREE.Color(rgbOf(p.headlineSide, '#294F0B'));
    const material = castMaterial(ctx, fit);
    const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' })
      .segment(str(p.headline, '').trim().toUpperCase()), s => s.segment);
    const slots = letterSlots(chars);
    const letters = chars.flatMap((c, i) => {
      const geo = castGlyph(ctx, c, font, top, bottom, side);
      if (!geo) return [];
      const mesh = new THREE.Mesh(geo, material);
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      return [{ mesh, ...slots[i]! }];
    });
    function cue(f: number, key: string, gain: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(f, win, SEG), { gain: num(p[gain], .32) });
    }
    cue(6, 'sound', 'volume');
    cue(123, 'secondSound', 'secondVolume');
    return {
      duration: win.duration,
      update(t) {
        root.visible = Math.min(t, win.duration - t) * stage.fps > .5;
        const f = Math.max(SEG.inStart, Math.min(SEG.outEnd, refFrameAt(t, win, SEG)));
        const shot = castFrame(f);
        letters.forEach(({ mesh, center, width }, i) => {
          const a = pose(f, i, letters.length);
          mesh.visible = a.size > 0;
          if (!mesh.visible) return;
          const u = Math.min(1, Math.max(0, (center + 181.5) / 378));
          const x = shot.x - 320 + (center + a.left * (1 - u) + a.right * u) * shot.scale;
          const sy = a.size * shot.scale * Math.cos(angle) / Math.cos(14 * Math.PI / 180);
          const y = 180 - shot.baseline - a.bottom + 32 * sy;
          mesh.position.set(x, y, 0);
          mesh.scale.set(width * a.size * shot.scale, sy, depth * shot.depth);
          mesh.updateMatrix();
          // 第三列为向后挤出的方向，正面上沿向画心微收。
          const e = mesh.matrix.elements;
          e[4] = -center * .00043 * sy;
          e[8] = center * .055 * shot.depth;
          e[9] = projection * shot.depth;
        });
      },
      dispose() {
        for (const { mesh } of letters) mesh.geometry.dispose();
        material.dispose();
      },
    };
  },
};
export default template;
