import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { showcase } from '../../_lib/src/showcase';
import { CUES, SEG, shot, slot, STREAKS } from './layout';
import { dash, reflected, shadows, stage, wipe } from './stage';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE } = ctx;
    const scene = showcase(ctx, SEG);
    const { root, group, fit, plane } = scene;
    CUES.forEach((at, i) => scene.cue(at, i ? `sound${i + 1}` : 'sound'));
    const w = ctx.stage.width / fit, h = ctx.stage.height / fit;
    const frame = { value: 0 }, smoke = { value: 0 }, light = { value: 0 };
    const size = { value: new THREE.Vector2(w, h) }, opacity = { value: 0 };
    const red = new THREE.Color(str(params.red, '#ED1433'));
    const tone = { value: new THREE.Vector3(red.r ** .455, red.g ** .455, red.b ** .455) };
    scene.backdrop(stage, { size, frame, tone, light }).renderOrder = -50;
    // 整幅合成后再裁烟边，避免遮罩深度被剪影层误判为玩家。
    const curtain = ctx.post(wipe, { size, frame, tone, smoke, opacity });
    const count = num(params.memberCount, 9);
    const members = [];
    const shine = { value: 0 };
    for (let i = 0; i < count; i++) {
      const skin = params[`skin${i + 1}`];
      const player = await ctx.resources.player(
        skin && typeof skin === 'object' && !Array.isArray(skin) && skin.source === 'user' && typeof skin.id === 'string'
          ? { source: 'user', id: skin.id, model: skin.model === 'slim' ? 'slim' : 'wide' }
          : skin && typeof skin === 'object' && !Array.isArray(skin) && skin.model === 'slim'
            ? { source: 'default', model: 'slim' } : null);
      const body = group(0, 0);
      body.add(player.object);
      player.object.scale.setScalar(1 / 1.875);
      const glow = plane(root, 1, 1, -105, reflected, { shine });
      glow.renderOrder = -20;
      const key = `name${i + 1}`;
      const label = str(params[key], '').trim() ? scene.label(root, key, 0, 0, 1, 40, '#FFF6F6', 'center', undefined, 'font') : null;
      members.push({ body, player, glow, label });
    }
    // 背景不写深度。只压暗比这张平面更靠近镜头的玩家，保留皮肤孔洞和各关节遮挡。
    const shade = { value: 1 };
    const layer = plane(root, w, h, -95, shadows, { amount: shade });
    for (const material of Array.isArray(layer.material) ? layer.material : [layer.material]) {
      material.depthFunc = 6; // Three.js GreaterDepth
    }
    layer.renderOrder = -10;
    const lines = ['team', 'caption'].map((key, row) => {
      const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params[key], '')), a => a.segment);
      const color = row ? str(params.ink, '#FA6F82') : '#FFF1F3';
      const holder = group(0, row ? 127 : -88, 99);
      const glyphs = chars.map(text => {
        const glyph = scene.keep(clipGlyph(ctx, { text, size: 2, cells: 2, font: fontOf(row ? params.font : params.titleFont),
          thicken: row ? 0 : 2, thickenY: 0, top: color, bottom: color, shadow: null }));
        holder.add(glyph.object);
        return glyph;
      });
      let x = 0;
      const gap = row ? 1.6 : .3;
      for (const g of glyphs) {
        g.object.position.x = x + g.width / 2;
        x += g.width + gap;
      }
      return { holder, glyphs, row, width: Math.max(1, x - gap) };
    });
    const rng = ctx.random('streaks');
    const dots = Array.from({ length: bool(params.sparks, true) ? STREAKS.count : 0 }, () => {
      const alpha = { value: 0 };
      const streak = plane(root, 1, 1, 156, dash, { alpha });
      const angle = rng.range(0, Math.PI * 2);
      return { alpha, streak, angle, phase: rng.range(0, STREAKS.span), origin: rng.range(21, STREAKS.radius),
        length: rng.range(2.5, STREAKS.length), bend: rng.range(-.9, .9) };
    });
    const actors = members;
    return {
      duration: scene.duration, cutTime: null,
      update(t) {
        const { f, visible } = scene.sample(t);
        const p = shot(f);
        root.visible = visible;
        frame.value = f;
        smoke.value = p.smoke;
        opacity.value = p.opacity;
        curtain.enabled = visible && (f < 13 || p.smoke > 0);
        light.value = p.light;
        shine.value = .33 * p.color;
        shade.value = 1 - p.color;
        layer.visible = p.color < 1;
        for (const [i, { body, player, glow, label }] of actors.entries()) {
          const at = slot(f, i, count, p);
          body.visible = glow.visible = at.visible;
          const foot = 180 - at.y - at.height / 2;
          body.position.set(at.x - 320, foot, at.z);
          body.scale.setScalar(at.height);
          const swing = 3 * Math.sin(.054 * f + i * 1.78);
          player.setPose({ bodyYaw: -at.yaw * .3, headYaw: at.yaw, headPitch: swing,
            parts: { leftArm: { z: -4, x: swing }, rightArm: { z: 4, x: -swing } } });
          glow.position.set(at.x - 320, foot - at.height * .05, -105);
          glow.scale.set(at.height * .92, at.height * .45, 1);
          if (label) {
            label.holder.visible = at.visible && p.color > 0;
            label.holder.position.set(at.x - 320, foot - 7 * p.scale, 94);
            label.holder.scale.setScalar(p.scale * Math.min(1, 9 / count));
            label.line.setOpacity(p.color);
          }
        }
        for (const { holder, row, glyphs, width } of lines) {
          const progress = row ? p.subtitle : p.title;
          const length = row ? Math.min(230, width * .6) : p.titleWidth;
          holder.position.set((row ? 0 : -6 + p.scale * 4) - length / 2, row ? -127 : 30 + (p.titleWidth - 106) * .23, 99);
          holder.scale.set(length / width, row ? .5 : p.titleWidth / 132, 1);
          for (const [j, g] of glyphs.entries()) {
            const k = Math.min(1, Math.max(0, progress * glyphs.length - j));
            g.object.visible = k > 0;
            g.object.scale.setScalar(k);
            g.setOpacity(k * (row ? .94 : .64));
          }
        }
        for (const d of dots) {
          const age = (f + d.phase) % STREAKS.span;
          const radius = d.origin + age * STREAKS.speed;
          const a = d.angle + d.bend * age / STREAKS.span;
          d.streak.position.set(radius * Math.cos(a), radius * Math.sin(a) * .64, 156);
          d.streak.rotation.z = a + d.bend;
          d.streak.scale.set(d.length, STREAKS.width * 3, 1);
          d.alpha.value = Math.sin(Math.PI * age / STREAKS.span) ** 3 * p.light;
        }
      },
      dispose: scene.dispose,
    };
  },
};
export default template;
