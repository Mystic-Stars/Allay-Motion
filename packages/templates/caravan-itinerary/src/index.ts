import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { plateau } from './plateau';
import { portrait } from './portraits';
import { scrollPaper, headWindow } from './scroll';
import { paperVisible, SEG, CUES, pose, paperPan, member } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const unit = Math.min(stage.width / 640, stage.height / 360);
    const extra = Math.max(0, stage.height / (2 * unit) - 180);
    const mapId = str(p.map, '').trim();
    const photo = mapId ? await ctx.resources.texture(mapId, { optional: true }) : null;
    const terrain = photo ? null : plateau(ctx);
    const scroll = num(p.scroll, 90);
    const image = photo?.image;
    const aspect = image && typeof image === 'object' && 'width' in image && 'height' in image &&
      typeof image.width === 'number' && typeof image.height === 'number' && image.height > 0 ? image.width / image.height : 1;
    const heads = await Promise.all(Array.from({ length: num(p.members, 4) }, (_, i) => portrait(ctx, i)));
    const slots = Array.from({ length: 5 }, () => new ctx.THREE.Vector3());
    const u = {
      uImage: { value: photo ?? terrain }, uUnit: { value: unit }, uPan: { value: new ctx.THREE.Vector2() },
      uHalf: { value: 0 }, uPaperY: { value: 0 }, uInk: { value: 0 },
      uSpan: { value: photo ? Math.max(404 + 5 * scroll, 260 * aspect) : 1154 },
      uCount: { value: heads.length }, uPose: { value: slots },
      uEntity: { value: slots.map((_, i) => heads[i]?.head ? 1 : 0) },
      ...Object.fromEntries(slots.map((_, i) => ['uFace' + i, { value: heads[i]?.texture ?? null }])),
    };
    const sheet = shaderQuad(ctx, { fragment: scrollPaper, uniforms: u, renderOrder: -600 });
    // 纸面先画，卷口和头像圆角只写深度，最后由实体绘制可见部分。
    const clip = heads.some(h => h.head) ? shaderQuad(ctx, { fragment: headWindow, uniforms: u, renderOrder: -500 }) : null;
    if (clip) {
      clip.material.colorWrite = false;
      clip.material.depthTest = clip.material.depthWrite = true;
      clip.material.depthFunc = ctx.THREE.AlwaysDepth;
      clip.mesh.position.z = 60 * unit;
    }
    for (const { head } of heads) {
      if (!head) continue;
      head.scale.setScalar(unit);
      ctx.scene.add(head);
    }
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
        sheet.mesh.visible = paperVisible(f) && Math.min(t, win.duration - t) * stage.fps > .5;
        if (clip) clip.mesh.visible = sheet.mesh.visible;
        u.uPaperY.value = a.y + extra * Math.max(0, (a.y - 45) / 270);
        u.uHalf.value = a.half;
        u.uInk.value = a.ink;
        const pan = paperPan(f, scroll, !!photo);
        u.uPan.value.set(pan.x, pan.y);
        slots.forEach((v, i) => {
          const q = member(f, i);
          v.set(q.x, q.y, q.angle);
          const head = heads[i]?.head;
          if (head) {
            head.visible = sheet.mesh.visible;
            head.position.set(unit * q.x, -unit * (q.y + u.uPaperY.value), 0);
            head.rotation.z = -q.angle;
          }
        });
      },
      dispose() {
        terrain?.dispose();
        for (const head of heads) head.owned?.dispose();
        clip?.dispose();
        sheet.dispose();
      },
    };
  },
};
export default template;
