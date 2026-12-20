import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, skinOf, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { showcase } from '../../_lib/src/showcase';
import { corners, CUES, KEY_LIGHTS, member, SEG, shot, SPARKS, titleLetter } from './layout';
import { backdrop, divider, finish, flash, panel, shadow } from './stage';

type Scene = ReturnType<typeof showcase>;
type Shot = ReturnType<typeof shot>;

function srgb(channel: number) {
  return channel <= .0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - .055;
}

function lettering(ctx: SetupContext, scene: Scene) {
  const { group, root, plane, fit } = scene;
  const { params, THREE } = ctx;
  const ink = str(params.ink, '#FAFAFA');
  const progress = { value: 0 };
  const segments = new Intl.Segmenter('en', { granularity: 'grapheme' });
  function plate(x: number, y: number, width: number, height: number, split = false) {
    const holder = group(x - 320, y - 180, 270);
    plane(holder, width, height, 0, panel, {
      bounds: { value: new THREE.Vector2(width, height) },
      reveal: width > 200 ? { value: 1 } : progress,
      border: { value: Number(split) },
    }).renderOrder = -5;
    return holder;
  }

  const left = plate(65, 53, 87, 63, true);
  const right = plate(566, 45, 86, 46);
  const heading = scene.label(left, 'countLabel', 0, -23, .73, 73, ink, 'center', undefined, 'font');
  const number = scene.label(right, 'numberLabel', -9, -14, .75, 59, ink, 'center', undefined, 'font');
  const clip = ctx.clip(number.line.object, { x: 0, y: 0, width: 0, height: 0 });
  const titleFont = fontOf(params.titleFont);

  function digits(text: string, parent: typeof left, isCount: boolean) {
    const chars = Array.from(segments.segment(text), g => g.segment);
    const weights = isCount && chars.length === 3 ? [29, 23, 17] : chars.map(() => 1);
    const total = weights.reduce((sum, w) => sum + w, 0);
    const width = (isCount ? 72 : 65) / total;
    let x = -(isCount ? 35 : 32);
    return chars.map((char, i) => {
      const glyph = scene.keep(clipGlyph(ctx, {
        text: char, size: 2, cells: 2, font: titleFont, top: ink, bottom: ink,
        thicken: 2, thickenY: 1, shadow: null,
      }));
      const w = weights[i]! * width;
      const h = isCount ? [33, 26, 20][i] ?? 20 : 21;
      glyph.object.position.set(x + w / 2, (isCount ? -22.5 : -15.5) + h / 2, 2);
      parent.add(glyph.object);
      x += w;
      return { glyph, index: i, sx: (w - .6) / glyph.width, sy: (h + 1) / glyph.height };
    });
  }
  const count = digits(str(params.count, '5/5'), left, true);
  const team = digits(str(params.teamNo, '???'), right, false);
  const roster = plate(320, 322, 401, 33);
  const bounds = [-200, -128, -54, 54, 128, 200];
  const names = bounds.slice(1).map((end, i) => {
    const start = bounds[i]!;
    if (i) plane(roster, 1.3, 16, 1, divider, {}).position.x = start;
    const word = scene.label(roster, `name${i + 1}`, (start + end) / 2, 0, 1.48, end - start - 7, ink, 'center', undefined, 'font');
    return { word, start, end };
  });
  const caption = scene.label(root, 'caption', 2, 116, 1.34, 97, ink, 'center', undefined, 'font');
  caption.holder.position.z = 270;
  const captionClip = ctx.clip(caption.line.object, { x: 0, y: 0, width: 0, height: 0 });

  const line = group(0, 0, -105);
  const title = Array.from(segments.segment(str(params.title, 'VICTORY')), g => g.segment);
  const glyphs = title.map(text => scene.keep(clipGlyph(ctx, {
    text, size: 2, cells: 2, font: titleFont, top: '#FFFFFF', bottom: '#FFFEF3',
    thicken: 3, thickenY: 2, bevel: true, wideEdge: true, edgeLight: .7, shadow: null,
  })));
  const gap = .32;
  const total = Math.max(1, glyphs.reduce((sum, g) => sum + g.width + gap, -gap));
  const height = Math.max(1, ...glyphs.map(g => g.height));
  let x = -total / 2;
  for (const glyph of glyphs) {
    glyph.object.position.x = x + glyph.width / 2;
    line.add(glyph.object);
    x += glyph.width + gap;
  }
  line.scale.x = Math.min(329 / total, 5);

  return (p: Shot) => {
    const c = corners(p.camera);
    progress.value = c.border;
    left.position.x = -255 + c.left;
    left.position.y = 127 - c.left * .25;
    left.scale.y = Math.min(1, Math.max(0, (p.camera - 2) / 11));
    left.visible = left.scale.y > 0;
    right.position.x = 246 + c.right;
    right.position.y = 135 + c.right * .36;
    heading.line.setOpacity(Math.min(1, p.camera / 5));
    const shown = Math.min(1, p.camera / 36) * 60;
    clip.setRect((right.position.x - 39 + shown / 2) * fit, (right.position.y + 14) * fit, shown * fit, 15 * fit);
    for (const { glyph, sx, sy, index } of count) {
      const k = Math.min(1, Math.max(0, (p.camera - 3 - index) / 6));
      glyph.object.scale.set(sx, sy * k, 1);
      glyph.object.visible = k > 0;
    }
    for (const { glyph, sx, sy, index } of team) {
      const k = Math.min(1, Math.max(0, (p.camera - index * 26 / Math.max(1, team.length - 1)) / 9));
      glyph.object.scale.set(sx * k, sy * k, 1);
      glyph.object.visible = k > 0;
    }
    for (const [i, glyph] of glyphs.entries()) {
      const pose = titleLetter(p.camera, i * 6 / Math.max(1, glyphs.length - 1));
      glyph.object.position.y = 180 - pose.y;
      glyph.object.visible = pose.scale > 0;
      glyph.object.scale.set(pose.scale, pose.scale * 52 / height, 1);
      glyph.setOpacity(Math.min(1, pose.scale * 1.85));
    }
    roster.position.y = 180 - p.barTop - 16;
    roster.visible = p.barTop < 360;
    for (const { word, start, end } of names) {
      const k = Math.min(1, Math.max(0, (p.names * 400 - 200 - start) / (end - start)));
      word.line.setOpacity(k);
      word.holder.position.y = (k - 1) * 4;
    }
    const captionWidth = 99 * p.caption;
    captionClip.setRect((-47.5 + captionWidth / 2) * fit, -116 * fit, captionWidth * fit, 24 * fit);
    caption.holder.visible = p.caption > 0;
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const scene = showcase(ctx, SEG);
    const { root, plane, fit } = scene;
    CUES.forEach((at, i) => scene.cue(at, i ? `sound${i + 1}` : 'sound'));
    const w = stage.width / fit;
    const h = stage.height / fit;
    const size = { value: new THREE.Vector2(w, h) };
    const light = { value: 1 };
    const cameraFrame = { value: 0 };
    const gold = new THREE.Color(str(params.gold, '#FFD21A'));
    const tone = { value: new THREE.Vector3(srgb(gold.r), srgb(gold.g) / (210 / 255), (srgb(gold.b) + .16) / (26 / 255 + .16)) };
    scene.backdrop(backdrop, { size, cameraFrame, light, tone }).renderOrder = -100;
    const frame = { value: 0 };
    const radius = { value: 0 };
    const opacity = { value: 0 };
    const smoke = { value: 0 };
    const mistAge = { value: 0 };
    const post = ctx.post(finish, { size, frame, radius, opacity, light, smoke, mistAge });

    const players = [];
    for (let i = 1; i <= 5; i++) {
      const skin = skinOf(params[`skin${i}`]);
      const player = await ctx.resources.player(skin);
      // 只为默认皮肤配席位灯色，保留用户皮肤本色和实体自身的逐面明暗。
      if (bool(params.stageLights, true) && !skin) {
        const key = KEY_LIGHTS[i - 1]!;
        player.object.traverse(part => {
          if (!(part instanceof THREE.Mesh)) return;
          for (const mat of Array.isArray(part.material) ? part.material : [part.material]) {
            if (!(mat instanceof THREE.ShaderMaterial)) continue;
            const tint = mat.uniforms.tint?.value;
            if (tint instanceof THREE.Vector3) tint.set(key[0], key[1], key[2]);
          }
        });
      }
      root.add(player.object);
      players.push(player);
    }
    // 背景不写深度，反向深度测试把黑幕限定在模型轮廓内。
    const dark = { value: 1 };
    const shade = plane(root, w, h, -140, shadow, { size, alpha: dark });
    for (const material of Array.isArray(shade.material) ? shade.material : [shade.material]) {
      material.depthFunc = 6;
    }
    shade.renderOrder = -30;
    const updateText = lettering(ctx, scene);
    const rng = ctx.random('podium-streak');
    const ink = { value: new THREE.Color(SPARKS.color) };
    const streaks = Array.from({ length: bool(params.sparks, true) ? SPARKS.count : 0 }, () => {
      const alpha = { value: 0 };
      const streak = plane(root, 1, 1, 232, flash, { alpha, ink });
      return {
        streak, alpha, angle: rng.range(0, Math.PI * 2), radius: rng.range(SPARKS.near, SPARKS.far),
        length: rng.range(SPARKS.minLength, SPARKS.maxLength), phase: rng.range(0, SPARKS.lifetime),
      };
    });
    const rise = num(params.rise, 55);
    const actors = players;
    return {
      duration: scene.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = scene.sample(t);
        root.visible = post.enabled = visible;
        const p = shot(f);
        frame.value = f;
        opacity.value = p.opacity;
        radius.value = p.radius;
        cameraFrame.value = p.camera;
        smoke.value = p.smoke;
        mistAge.value = p.mistAge;
        light.value = p.light;
        dark.value = 1 - p.color ** 2.2;
        for (const [i, actor] of actors.entries()) {
          const m = member(f, i, rise, p);
          actor.object.position.set(m.x - 320, 180 - m.base, m.z);
          const unit = m.height / 1.875;
          actor.object.scale.set(unit * m.width, unit, unit);
          actor.setPose({
            bodyYaw: m.bodyYaw, headYaw: m.yaw - m.bodyYaw, headPitch: m.pitch,
            parts: { head: { z: m.roll }, leftArm: { z: -1.2, x: 2 }, rightArm: { z: 1.2, x: -2 } },
          });
        }
        updateText(p);
        for (const s of streaks) {
          const age = (f + s.phase) % SPARKS.lifetime;
          const a = s.angle + age * SPARKS.speed;
          s.streak.position.set(Math.cos(a) * s.radius, Math.sin(a) * s.radius * .62, 232);
          s.streak.rotation.z = a + Math.PI / 2;
          s.streak.scale.set(s.length, SPARKS.width, 1);
          s.alpha.value = .44 * Math.sin(Math.PI * age / SPARKS.lifetime) ** 3 * p.light;
        }
      },
      dispose: scene.dispose,
    };
  },
};

export default template;
