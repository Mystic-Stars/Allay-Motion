// C112 悬物题签（docs/templates/suspended-caption.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, captionPose, pose } from './layout';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { blurAlpha } from '../../_lib/src/soft-silhouette';
import { emeraldPose } from './emerald';
import { warmEmerald } from './finish';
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
    const ink = str(params.ink, '#B2FF34');
    const edge = str(params.edge, '#D0FF50');
    const plane = new THREE.PlaneGeometry(1, 1);
    const font = fontOf(params.font);
    const strength = num(params.glow, .24);
    const emerald = params.item === 'minecraft:emerald' && h?.kind === 'item';
    const finish = emerald ? warmEmerald(THREE, token, num(params.emeraldTint, 1)) : null;
    const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params.caption, '')), s => s.segment);
    const letters = chars.map((text, i) => {
      const glyph = clipGlyph(ctx, {
        text,
        size: 3.6,
        font,
        top: ink,
        bottom: edge,
        bevel: true,
        edgeLight: .31,
        shadow: null
      });
      // 字形框可能带右侧留白。按实际墨迹量宽，不能把留白再算一次字距。
      const bmp = ctx.text.rasterize({ text, font: { ...font, shadow: false }, size: 3.6, align: 'left', cells: 1 });
      let left = bmp.width, right = -1;
      for (let j = 0; j < bmp.data.length; j++) {
        if (!bmp.data[j]) continue;
        left = Math.min(left, j % bmp.width);
        right = Math.max(right, j % bmp.width);
      }
      const blank = right < left;
      const width = blank ? 9.6 : (right - left + 1) * 3.6;
      const bearing = blank ? 0 : (bmp.width - left - right - 1) * 1.8;
      const pair = text + (chars[i + 1] ?? '');
      const gap = pair === 'It' ? 2 : pair === 'em' ? 5.2 : 3.6;
      // 空格不发光。
      const halo = () => {
        if (blank || strength <= 0) return;
        const alpha = Uint8Array.from(bmp.data, v => v ? 255 : 0);
        const pad = 6;
        const data = blurAlpha(alpha, bmp.width, bmp.height, pad, 3.6);
        const w = bmp.width + 2 * pad, h = bmp.height + 2 * pad;
        const pixels = new Uint8Array(w * h * 4).fill(255);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          pixels[4 * ((h - y - 1) * w + x) + 3] = Math.round(255 * data[y * w + x]!);
        }
        const map = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
        map.minFilter = map.magFilter = THREE.LinearFilter;
        map.needsUpdate = true;
        const mat = new THREE.MeshBasicMaterial({ map, color: edge, transparent: true, opacity: 1.44 * strength, depthWrite: false });
        const glow = new THREE.Mesh(plane, mat);
        glow.position.z = -1;
        glow.scale.set(w * 3.6, h * 3.6, 1);
        glyph.object.add(glow);
        return () => { map.dispose(); mat.dispose(); };
      };
      root.add(glyph.object);
      return {
        glyph, release: halo(), width, bearing, gap: i + 1 === chars.length ? 0 : gap
      };
    });
    const width = letters.reduce((sum, v) => sum + v.width + v.gap, 0);
    const sx = Math.min(1.04, 201 / Math.max(1, width));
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
          token.scale.set(q.width * q.breadth, q.height * q.length, q.thickness);
          token.rotation.set(0, q.turn * deg, -(q.axis + 90) * deg, 'ZXY');
          token.position.set(q.x, -4 + (4 - q.y) * bob / 4, 0);
        } else {
          token.scale.set(p.span, p.span, h?.kind === 'item' ? 280 : p.span);
          token.rotation.set(p.pitch * deg, p.yaw * deg, -p.roll * deg, 'ZXY');
          token.position.set(p.x, -4 + p.float * bob, 0);
        }
        let x = -width / 2;
        for (const [i, { glyph, width: w, gap, bearing }] of letters.entries()) {
          const a = captionPose(f, i, (x + w / 2) * sx);
          glyph.object.visible = a.pop > 0;
          glyph.object.position.set(a.x + bearing * sx * a.pop, a.y, 120);
          glyph.object.scale.set(sx * a.pop, a.pop * 1.025, 1);
          x += w + gap;
        }
      },
      dispose() {
        for (const l of letters) { l.glyph.dispose(); l.release?.(); }
        finish?.dispose();
        plane.dispose();
      }
    };
  }
};
export default template;
