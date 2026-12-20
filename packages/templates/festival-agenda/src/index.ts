// C300 庆典日程签（docs/templates/festival-agenda.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, ICON_STARTS, PAGE, cellCenter, hiddenHeights, pose, iconScale, lidAt } from './layout';
import { loadImage, coverUv } from '../../_lib/src/channel-image';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { fragment } from './paper';
import { shaderQuad } from '../../_lib/src/shader-kit';
const template: TemplateModule = {
  async setup(ctx) {
    const {
      stage,
      params,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    gui.root.scale.setScalar(fit);
    const frame = {
      value: 0
    };
    const tint = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    function label(key: string, x: number, y: number, size: number, width: number, color: string, align: 'left' | 'center' | 'right' = 'left', face = 'font', shadow = false) {
      const t = ctx.text.create({
        text: str(params[key], ''),
        font: fontOf(params[face]),
        size,
        color,
        align: align === 'left' || align === 'right' ? align : 'center',
        shadow
      });
      t.object.scale.x = Math.min(1.55, width / Math.max(1, t.width));
      gui.put(t.object, x - 320, y - 180, 130);
      return t;
    }
    const size = { value: 1 }, x = { value: 325 }, y = { value: 181 };
    const hidden = { value: hiddenHeights(0) };
    const ends = Array.from({ length: hidden.value.length }, () => new THREE.Vector2());
    const widths = Array.from({ length: hidden.value.length }, () => new THREE.Vector2());
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -70,
      uniforms: {
        frame,
        fit: {
          value: fit
        },
        size,
        x, y, hidden, ends: { value: ends }, widths: { value: widths },
        paper: tint('paper'),
        silk: tint('silk'),
        slot: tint('slot')
      }
    });
    // 纸面在透明队列绘制，需要保留先画入深度缓冲的三个方块格。
    bg.mesh.position.z = -800;
    bg.material.depthTest = true;
    own.push(bg);
    const caption = label('caption', 157, 86, 1.2, 52, str(params.ink, ''));
    const letters = Array.from(str(params.title, '')).map(text => ctx.text.create({
      text, font: fontOf(params.font), size: 3.6, color: str(params.ink, ''), align: 'left'
    }));
    const sx = Math.min(1.55, 140 / Math.max(1, letters.reduce((sum, t) => sum + t.width + 2, 0) - 2));
    let left = -168;
    for (const t of letters) {
      gui.put(t.object, left, 0, 130);
      t.object.scale.x = sx;
      left += (t.width + 2) * sx;
    }
    const chest = params.item1 === 'minecraft:chest'
      ? await ctx.resources.entity('minecraft:chest', { optional: true }) : null;
    const obsidian = params.item5 === 'minecraft:obsidian'
      ? await ctx.resources.block('minecraft:obsidian', { optional: true, shading: true }) : null;
    const icons = await Promise.all(Array.from({
      length: ICON_STARTS.length
    }, async (_, i) => {
      const x = PAGE.pitch * (i % 5 - 2);
      const paired = i % 5 === 1 || i % 5 === 3;
      const artwork = [2, 5, 7, 9].includes(i);
      const image = artwork ? await loadImage(ctx, params[`image${i + 1}`]) : null;
      const cell = (i === 0 && params.item1 === 'minecraft:chest') || (i === 4 && params.item5 === 'minecraft:obsidian') || (artwork && (image || !params.picturesAsItems));
      const icon = cell ? null : await recipePiece(ctx, gui, `item${i + 1}`, x, 0, paired ? 36 : 40);
      const holder = icon?.holder ?? new THREE.Group();
      if (!icon) gui.put(holder, x, 0, 4);
      if (image) {
        const picture = gui.quads(1, image.texture, 1);
        own.push(picture);
        picture.rect(0, -21.5, -21.5, 43, 43);
        picture.uv(0, ...coverUv(image.aspect, 1));
        picture.commit();
        holder.add(picture.object);
      }
      if (i === 0 && chest) {
        const view = new THREE.Group();
        view.rotation.set(.43, -.77, 0, 'XYZ');
        view.position.y = -11.5;
        view.scale.setScalar(21.5);
        view.add(chest.object);
        holder.add(view);
      }
      // 第五格能看到门框顶面和右侧，门内的紫光位于框厚的中面。
      if (i === 4 && obsidian) {
        const gate = new THREE.Group();
        gate.rotation.set(.32, -.69, 0, 'XYZ');
        gate.scale.setScalar(6.85);
        for (let row = 0; row < 5; row++) for (let col = 0; col < 4; col++) {
          if (row > 0 && row < 4 && col > 0 && col < 3) continue;
          const block = obsidian.single();
          block.position.set(col - 1.5, 2 - row, 0);
          gate.add(block);
        }
        const portal = gui.quads(1, null, 0);
        own.push(portal);
        portal.rect(0, -1, -1.5, 2, 3);
        portal.color(0, '#6406AB');
        portal.commit();
        gate.add(portal.object);
        holder.add(gate);
      }
      const cross = paired ? await recipePiece(ctx, gui, `item${i + 1}`, x, 0, 36) : null;
      if (cross) cross.holder.position.z = 9;
      return {
        holder,
        cross,
        i
      };
    }));
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        frame.value = f;
        hidden.value = hiddenHeights(f);
        bg.mesh.visible = gui.root.visible = visible && p.size > 0 && f < 161.5;
        size.value = p.size;
        x.value = p.x;
        y.value = p.y;
        p.faces.forEach(([top, bottom, near, far], i) => {
          ends[i]!.set(top, bottom);
          widths[i]!.set(near, far);
        });
        gui.root.position.set((p.x - 320) * fit, (180 - p.y) * fit, 0);
        gui.root.scale.set(fit * p.size, fit * p.size, fit);
        const [top, bottom] = p.faces[0];
        const tilt = (bottom - top) / 81;
        caption.object.position.set(-168, 181 - top - 23 * tilt, 130);
        caption.object.scale.y = tilt;
        caption.setOpacity(.72 * Math.min(1, p.heading * 2));
        letters.forEach((t, i) => {
          t.object.position.y = 181 - top - 43 * tilt;
          t.object.scale.y = tilt;
          t.setOpacity(Math.min(1, Math.max(0, p.heading * letters.length - i)));
        });
        for (const {
          holder,
          cross,
          i
        } of icons) {
          const k = iconScale(f, i);
          const center = cellCenter(p.faces[1], i);
          const cx = center.x, cy = 181 - center.y;
          holder.position.set(cx, cy, 4);
          holder.visible = k > 0;
          holder.scale.setScalar(k);
          if (i === 0 && chest) chest.setPose({ controls: { lid: lidAt(f) } });
          if (cross) {
            cross.holder.position.set(cx, cy, 9);
            cross.pose(k);
            cross.holder.scale.x = -k;
          }
        }
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
