// C112 悬物题签（docs/templates/suspended-caption.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { blurAlpha } from '../../_lib/src/soft-silhouette';
import { emeraldPose } from './emerald';
const template: TemplateModule = {
  async setup(ctx) {
    const {
      params,
      stage,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const root = new THREE.Group();
    ctx.scene.add(root);
    const h = await ctx.resources.item(str(params.item, 'minecraft:emerald'), {
      optional: true
    });
    const token = h?.single() ?? ctx.text.create({
      text: '◆',
      size: .1,
      align: 'center',
      color: '#93EF36'
    }).object;
    root.add(token);
    const ink = str(params.ink, '#ADFF44');
    const edge = str(params.edge, '#F9FF8A');
    const plane = new THREE.PlaneGeometry(1, 1);
    const font = fontOf(params.font);
    const strength = num(params.glow, .24);
    const emerald = params.item === 'minecraft:emerald' && h?.kind === 'item';
    const letters = [...str(params.caption, '')].map((text, i) => {
      const glyph = clipGlyph(ctx, {
        text,
        size: 3.6,
        font,
        top: ink,
        bottom: edge,
        bevel: true,
        edgeLight: .7,
        shadow: null
      });
      // 每个字独立弹入，光晕也按各自笔画的覆盖率卷积，空格不发光。
      const halo = () => {
        if (!text.trim() || strength <= 0) return;
        const bmp = ctx.text.rasterize({ text, font: { ...font, shadow: false }, size: 3.6, align: 'left', cells: 1 });
        const alpha = Uint8Array.from(bmp.data, v => v ? 255 : 0);
        const pad = 5;
        const data = blurAlpha(alpha, bmp.width, bmp.height, pad, 3);
        const w = bmp.width + 2 * pad, h = bmp.height + 2 * pad;
        const pixels = new Uint8Array(w * h * 4).fill(255);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          pixels[4 * ((h - y - 1) * w + x) + 3] = Math.round(255 * data[y * w + x]!);
        }
        const map = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
        map.minFilter = map.magFilter = THREE.LinearFilter;
        map.needsUpdate = true;
        const mat = new THREE.MeshBasicMaterial({ map, color: ink, transparent: true, opacity: 1.56 * strength, depthWrite: false });
        const glow = new THREE.Mesh(plane, mat);
        glow.position.z = -1;
        glow.scale.set(w * 3.6, h * 3.6, 1);
        glyph.object.add(glow);
        return () => { map.dispose(); mat.dispose(); };
      };
      root.add(glyph.object);
      return {
        glyph, release: halo(),
        width: text.trim() ? glyph.width + 3.6 : 12,
        delay: [7, 6, 3, 5, 0, 1, 12, 7, 2][i % 9] ?? 0
      };
    });
    const width = letters.reduce((sum, v) => sum + v.width, 0);
    const sx = Math.min(1.26, 207 / Math.max(1, width));
    const bob = num(params.bob, 4);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        root.visible = visible && p.size > 0;
        root.scale.setScalar(fit * p.size);
        const deg = Math.PI / 180;
        if (emerald) {
          const q = emeraldPose(f);
          token.scale.set(q.width, q.height, 266);
          token.rotation.set(0, q.turn * deg, -(q.axis + 90) * deg, 'ZXY');
          token.position.set(q.x, -4 + (4 - q.y) * bob / 4, 0);
        } else {
          token.scale.set(p.span, p.span, h?.kind === 'item' ? 280 : p.span);
          token.rotation.set(p.pitch * deg, p.yaw * deg, -p.roll * deg, 'ZXY');
          token.position.set(p.x, -4 + p.float * bob, 0);
        }
        let x = -width / 2;
        for (const {
          glyph,
          width: w,
          delay
        } of letters) {
          const pop = Math.max(0, Math.min(1, (f - 30 - delay) / 9));
          glyph.object.visible = pop > 0;
          glyph.object.position.set((x + w / 2) * sx, 79 + 4 * pop + Math.sin(f * .065 + delay) * 1.2, 120);
          glyph.object.scale.set(sx * pop, pop, 1);
          x += w;
        }
      },
      dispose() {
        for (const l of letters) { l.glyph.dispose(); l.release?.(); }
        plane.dispose();
      }
    };
  }
};
export default template;
