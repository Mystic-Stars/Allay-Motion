import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { captionGlyph, captionLayout } from './caption';
import { showcase } from '../../_lib/src/showcase';
import { captionAt, cardAt, clamp, offset, route, sceneAt, SEG } from './layout';
import { exhibit } from './exhibits';
import { BANNER, FACE, MASK, POINTER, REFLECTION, WALL } from './surface';

const slots = ['minecraft:golden_axe', 'minecraft:blaze_rod', 'minecraft:netherite_hoe', 'minecraft:bow', 'minecraft:diamond_sword', 'minecraft:mace'];
const palette = [[209, 73, 25], [232, 143, 23], [220, 12, 7], [81, 20, 184], [12, 145, 15], [15, 94, 178]];
const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE } = ctx;
    const s = showcase(ctx, SEG);
    const count = num(params.count, 6);
    const path = route(count, num(params.fromIndex, 3), num(params.toIndex, 4));
    const shift = { value: 0 }, radius = { value: 0 }, frame = { value: 0 };
    s.backdrop(MASK, { frame, radius }, true);
    s.backdrop(WALL, { shift });
    const ring = s.group(0, -27);
    const cards = await Promise.all(Array.from({ length: count }, async (_, i) => {
      const group = s.group(0, 0, 0, ring);
      const [r, g, b] = palette[i]!;
      const fade = { value: 1 }, slant = { value: 0 };
      const face = s.plane(group, 148, 256, -92, FACE, { tint: { value: new THREE.Vector3(r, g, b) }, fade, slant });
      const key = `slot${i + 1}`;
      const faceted = params.facets === true && params[key] === slots[i];
      const icon = s.group(0, 0, 0, group);
      let hasExhibit = faceted;
      if (faceted) icon.add(exhibit(ctx, s, i));
      else {
        const id = str(params[key], '').trim();
        const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
        const model = s.group(0, 0, 0, icon);
        model.rotation.set(.13, [-.33, .26, -.32, .39, -.38, .28][i]!, ([.72, .65, .86, .79, .73, .8][i]! + (id === slots[i] ? [.08, -.05, .19, -.064, .13, .03][i]! : 0)));
        if (handle) {
          const mesh = handle.single({ view: 'model', glint: i === 3 && id === slots[i] });
          mesh.scale.setScalar(134);
          model.add(mesh);
          hasExhibit = true;
          // 紧贴模型正面（厚 1/16）取反光，避免偏航时产生第二个轮廓。
          if (id === slots[i] && mesh instanceof THREE.Mesh && mesh.material instanceof THREE.MeshBasicMaterial && mesh.material.map) {
            s.plane(model, 154, 154, 134 / 32 + .05, REFLECTION, {
              tex: { value: mesh.material.map }, tint: { value: new THREE.Vector3(r, g, b) },
            });
          }
        } else if (id) s.label(model, key, 0, 0, 10, 134, '#F3E9CC', 'center', '?', 'font');
      }
      // 两种展品的投影都固定在卡底，不跟随滚转和浮动。空槽不画投影。
      const shadowInk = hasExhibit && s.keep(new THREE.MeshBasicMaterial({ color: 0x090312, transparent: true, depthWrite: false }));
      if (shadowInk) {
        const shadow = new THREE.Mesh(s.keep(new THREE.CircleGeometry(1, 48)), shadowInk);
        shadow.position.set(0, -100, -82);
        shadow.scale.set(48, 9, 1);
        group.add(shadow);
      }
      return (f: number, current: number) => {
        const x = offset(i, current, count);
        const card = cardAt(x, count);
        group.visible = card.fade > 0;
        group.position.set(card.x, -card.y, -Math.abs(x) * 24);
        group.scale.set(card.w / 148, card.h / 236, 1);
        face.visible = card.fade > 0;
        fade.value = card.fade;
        if (shadowInk) shadowInk.opacity = .41 * card.fade;
        slant.value = Math.max(-1, Math.min(1, x));
        icon.position.y = (i === 2 ? 5 : -4) + Math.sin((f + 12 * i) / 17) * 6;
        if (faceted) {
          icon.rotation.z = 0.057 * Math.sin(f / 30 + i);
          icon.scale.setScalar(card.fade);
        } else {
          // 先转向，再沿卡片坐标压窄。否则斜放物品的长边也会被横向缩短。
          const local = params[key] === slots[i];
          const narrow = local ? [1.12, .76, 1.22, .98, .64, 1.24][i]! : .92;
          icon.scale.set(card.fade * narrow, card.fade * (local ? [1.04, 1.13, 1.23, 1, 1.01, .95][i]! : 1.1), card.fade);
        }
      };
    }));
    const banner = s.group(0, 129, 128);
    s.plane(banner, 640, 64, 0, BANNER, { shift, frame });
    const captions = [path.start, path.end].map((i, j) => {
      const label = str(params[`name${i + 1}`], '').trim();
      const layout = captionLayout(label, fontOf(params.font));
      const base = s.group(layout ? 0 : 2, -5, 16 + j * 8, banner);
      const parts = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(label));
      let width = 0;
      const glyphs = parts.map(({ segment }, k) => {
        if (!segment.trim()) { width += 16; return null; }
        const bounds = layout?.[k];
        const glyph = captionGlyph(ctx, s, segment, j > 0, bounds ? bounds[1] - bounds[0] : undefined);
        const x = (bounds ? bounds[0] : width) + glyph.width / 2;
        width += glyph.width + 1.7;
        const tilt = s.group(0, 0, 0, base);
        tilt.add(glyph.object);
        glyph.object.rotation.x = 0.44;
        return { glyph, x, tilt };
      });
      width = Math.max(1, width - 1.7);
      const target = j ? 342 : 269;
      const scale = layout ? 1 : Math.min(1.15, target / width);
      return (f: number) => {
        base.visible = !j || path.step !== 0;
        for (const [k, entry] of glyphs.entries()) {
          if (!entry) continue;
          const { glyph, x, tilt } = entry;
          const p = captionAt(f, j > 0, k / Math.max(1, parts.length - 1), path.step !== 0);
          tilt.visible = p.opacity > 0;
          const offsetX = x - (layout ? 320 : width / 2);
          tilt.position.set(offsetX * scale * p.width, p.lift, 0);
          // 由两轴倾角产生向内收的竖笔，补偿投影缩短，横笔仍保持水平。
          tilt.rotation.y = -offsetX / (layout ? target : width) * 0.71;
          glyph.object.scale.set(scale * p.width * p.scale / Math.cos(tilt.rotation.y), (layout ? 1 : 1.1) * p.scale / Math.cos(0.44), 1);
          glyph.clipY.value = (banner.position.y - 28 * banner.scale.y) * s.fit;
          glyph.opacity.value = p.opacity;
        }
      };
    });
    const pointer = s.plane(s.root, 28, 28, 1820 / s.fit, POINTER, {});
    s.cue(11, 'moveSound', 'moveVolume');
    if (path.step) s.cue(111);
    s.cue(296, 'moveSound', 'moveVolume');
    s.cue(282, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f, visible } = s.sample(t);
        const state = sceneAt(f);
        s.root.visible = visible && state.visible;
        frame.value = f; radius.value = state.iris;
        shift.value = path.step === 0 ? 0 : state.blend;
        ring.position.set(state.pan, 27 - state.drop, 0);
        ring.scale.setScalar(state.zoom);
        for (const pose of cards) pose(f, path.start + path.step * state.shift);
        const exit = clamp((f - 273) / 17);
        banner.scale.set(1 + 0.24 * exit, clamp((f - 18) / 15) * (1 + 0.09 * exit), 1);
        banner.position.y = -129 - 15 * exit - state.drop * 0.31;
        banner.visible = f > 18;
        for (const draw of captions) draw(f);
        // 退场挖孔之后仍要画指针，深度遮罩在不透明物体之前写入。
        pointer.renderOrder = 500;
        pointer.visible = state.pointerScale > 0;
        pointer.position.set(state.x - 320, 180 - state.y, 1820 / s.fit);
        pointer.scale.setScalar(state.pointerScale);
      },
    };
  },
};
export default template;
