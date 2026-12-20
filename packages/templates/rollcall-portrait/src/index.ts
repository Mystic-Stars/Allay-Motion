import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, skinOf, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { SEG, curtain, lettering, typeAt, walk } from './layout';
import { composite, splash } from './print';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const s = showcase(ctx, SEG);
    const canvas = { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) };
    const frame = { value: 0 }, open = { value: 0 }, solid = { value: params.solid === true };
    const accent = str(params.accent, '#FF69C6');
    const inputs = {
      canvas, frame, solid, accent: { value: new THREE.Color(accent) },
      radius: { value: 0 }, edgeX: { value: 0 }, exiting: { value: false }, painted: { value: false },
    };
    const ink = s.backdrop(splash, { ...inputs, open });
    ink.renderOrder = -100;
    const post = ctx.post(composite, inputs);
    const actor = s.group(0, 0);
    const player = await ctx.resources.player(skinOf(params.skin), { optional: true });
    const unit = 206;
    if (player) {
      // 腿的旋转不改变眼线，脚底原点换到距眼睛 27.516 个皮肤像素的位置。
      actor.add(player.object);
      player.object.scale.setScalar(unit);
      player.object.position.y = -27.516 * unit * .9375 / 16;
    }

    const font = fontOf(params.font);
    const face = font.family === 'minecraft:default' && !font.italic && !font.underline
      && !font.strikethrough && !font.shadow && !font.outline;
    const lines = ['title', 'subtitle', 'line1', 'line2', 'line3'].map(key => [...str(params[key], '').trim()]);
    const widths = [260, 254, 269, 186, 105];
    const rows = lines.map(() => ({ advance: 0 }));
    const columns = Array.from({ length: Math.max(...lines.map(line => line.length)) }, (_, j) =>
      lines.flatMap((line, i) => {
        const glyph = line[j];
        if (!glyph) return [];
        const title = i < 2;
        const raster = Math.max(1, s.fit);
        const size = title ? 5.76 : 1.73;
        const t = ctx.text.create({
          text: glyph, size: size * raster, align: 'center',
          color: title ? str(params.titleColor, '#FFFFFF') : accent,
          font: title && face ? { ...font, bold: true, italic: true } : font,
        });
        const width = glyph === ' ' ? size * 3.45 : t.width / raster + (title ? 1.2 : .08);
        const row = rows[i]!;
        const offset = row.advance + width / 2;
        row.advance += width;
        const holder = s.group(0, 0, 540);
        holder.add(t.object);
        t.object.scale.setScalar(1 / raster);
        return [{ t, holder, offset, i, j }];
      })).flat();
    s.cue(15);
    s.cue(189);
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const sample = s.sample(t);
        const f = sample.f;
        const c = curtain(f);
        const w = walk(f);
        const layout = lettering(f);
        frame.value = f;
        open.value = Math.min(1, Math.max(0, (f - 8) / 4));
        s.root.visible = sample.visible && c.actor;
        post.enabled = s.root.visible;
        inputs.radius.value = c.radius;
        inputs.edgeX.value = c.edge;
        inputs.exiting.value = c.exiting;
        inputs.painted.value = c.painted;
        const shift = Math.sin(w.look * Math.PI / 180) * unit * .9375 / 4;
        actor.position.set(w.x - 320 + shift * Math.cos(w.lean), 180 - w.y + shift * Math.sin(w.lean), 0);
        actor.rotation.z = w.lean;
        player?.setPose({
          bodyYaw: w.yaw, headYaw: w.look - w.yaw, headPitch: -3,
          parts: {
            rightArm: { x: w.swing, z: 11 }, leftArm: { x: -w.swing, z: -6 },
            rightLeg: { x: -w.swing }, leftLeg: { x: w.swing },
          },
        });
        for (const { t: text, holder, offset, i, j } of columns) {
          const { k, opacity } = typeAt(f, i, j, lines[i]!.length);
          const sx = Math.min(1.22, widths[i]! / Math.max(1, rows[i]!.advance));
          const x = (i < 2 ? 274 : 286) + offset * sx + layout.push;
          const y = i < 2 ? 139 + i * 44.5 - 20.1 * k : 201.5 + (i - 2) * 17.6;
          holder.position.x = 64 + (x - 384) * layout.zoom;
          holder.position.y = (180 - y) * layout.zoom;
          holder.scale.set(k * sx * layout.zoom, k * layout.zoom, 1);
          holder.visible = k > 0;
          text.setOpacity(opacity);
        }
      },
    };
  },
};
export default template;
