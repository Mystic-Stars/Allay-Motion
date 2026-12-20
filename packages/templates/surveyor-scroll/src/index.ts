import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { board } from './board';
import { highlands } from './highlands';
import { parchment } from './parchment';
import { lettering } from './lettering';
import { SEG, CUES, pose, paperSpan, tubeWidth, labelAlpha } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const unit = Math.min(stage.width / 640, stage.height / 360);
    const extra = Math.max(0, stage.height / (2 * unit) - 180);
    const mapId = str(p.map, '').trim(), woodId = str(p.wood, '').trim();
    const photo = mapId ? await ctx.resources.texture(mapId, { optional: true }) : null;
    const plank = woodId ? await ctx.resources.texture(woodId, { optional: true }) : null;
    const terrain = photo ? null : highlands(ctx);
    const image = photo?.image;
    const aspect = image && typeof image === 'object' && 'width' in image && 'height' in image &&
      typeof image.width === 'number' && typeof image.height === 'number' && image.height > 0 ? image.width / image.height : 1;
    const letters = lettering(ctx);
    const u = {
      uMap: { value: photo ?? terrain }, uUnit: { value: unit }, uY: { value: 0 }, uHalf: { value: 0 },
      uRoll: { value: tubeWidth(num(p.roll, 18)) }, uSpan: { value: paperSpan(aspect) }, uInk: { value: 0 },
      uLetters: { value: letters.texture }, uSigns: { value: letters.signs }, uTitle: { value: 0 },
      uAlpha: { value: new Float32Array(letters.signs.length) },
    };
    const sheet = shaderQuad(ctx, { fragment: parchment, renderOrder: -600, uniforms: u });
    const wood = { uWood: { value: plank }, uGrain: { value: !!plank }, uUnit: u.uUnit, uEdge: { value: 0 }, uOffset: { value: 0 }, uAngle: { value: 0 } };
    const backing = shaderQuad(ctx, { fragment: board, renderOrder: -610, uniforms: wood });
    function cue(frame: number, key: string, volume: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(frame, win, SEG), { gain: num(p[volume], .3) });
    }
    cue(CUES[0], 'sound', 'volume');
    cue(CUES[1], 'markSound', 'markVolume');
    cue(CUES[2], 'lastSound', 'lastVolume');
    return {
      duration: win.duration,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const a = pose(f);
        backing.mesh.visible = sheet.mesh.visible = t > win.in.start && t < win.out.end && f < 244;
        u.uHalf.value = a.half;
        u.uY.value = a.y + extra * Math.max(0, (a.y - 45) / 280);
        u.uInk.value = a.ink;
        u.uTitle.value = letters.title ? a.title : 0;
        for (let i = 0; i < letters.signs.length; i++) u.uAlpha.value[i] = labelAlpha(f, i);
        wood.uEdge.value = a.wood * (1 + extra / 180);
        wood.uAngle.value = a.angle;
        wood.uOffset.value = a.offset * (1 + extra / 180);
      },
      dispose() {
        backing.dispose();
        terrain?.dispose();
        letters.texture.dispose();
        sheet.dispose();
      },
    };
  },
};
export default template;
