import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, skinOf, str } from '../../_lib/src/gui-kit';
import { extrudedTitle } from '../../_lib/src/extruded-title';
import { showcase } from '../../_lib/src/showcase';
import { CUES, letterPose, meter, pose, SEG } from './layout';
import { finish, link, panel, room } from './cave';
import { titleInk } from './letters';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const scene = showcase(ctx, SEG);
    const { root, fit, group, plane } = scene;
    CUES.forEach((f, i) => scene.cue(f, i ? `sound${i + 1}` : 'sound'));
    const size = { value: new THREE.Vector2(stage.width / fit, stage.height / fit) };
    const scale = { value: 1 }, amount = { value: 0 }, mist = { value: 0 };
    const fade = { value: 0 }, frame = { value: 0 };
    const webId = str(params.web, '').trim();
    const web = webId ? await ctx.resources.texture(webId, { optional: true }) : null;
    const bg = scene.backdrop(room, { size, scale, amount, mist, frame, web: { value: web }, hasWeb: { value: !!web } });
    bg.renderOrder = -100;
    const skin = skinOf(params.skin);
    const player = await ctx.resources.player(skin);
    // 正交相机以舞台长边四倍为距离，UI 最近的侧墙也在角色前方。只给角色加轮廓光。
    const span = Math.max(stage.width, stage.height);
    const grade = ctx.post(finish, {
      size, fade, frame,
      playerDepth: { value: (3.99 * span - 106 * fit) / (15.99 * span) },
      lamp: { value: num(params.lighting, 1) * (typeof skin === 'object' && skin?.source === 'user' ? .2 : 1) },
    });
    // 绕身体中点翻身，脚底锚点随模型一起转，避免半圈内扫出画面。
    const body = group(0, 0);
    player.object.position.y = -.5;
    player.object.scale.setScalar(1 / 1.875);
    body.add(player.object);
    const ui = group(0, 0, 130);
    const titleFont = fontOf(params.titleFont);
    const lettering = titleFont.family === 'minecraft:default' && !titleFont.bold
      ? { ...ctx, text: { ...ctx.text, rasterize: (opts: Parameters<typeof ctx.text.rasterize>[0]) =>
          titleInk(ctx.text.rasterize(opts), typeof opts.text === 'string' ? opts.text : '') } }
      : ctx;
    const heading = scene.keep(extrudedTitle(lettering, {
      font: titleFont, text: str(params.title, '').trim(),
      width: 243, height: 43, depth: 19, rim: .6, top: str(params.cream, '#F8F6D9'),
      bottom: '#C4BC91', side: '#6F614A', outline: '#251E18', flecks: .08, gap: .42,
    }));
    ui.add(heading.group);
    heading.group.position.set(3.8, -119.5, 43);
    const active = num(params.active, 2), charge = num(params.charge, 100), other = num(params.secondary, 82);
    const meters: ((frame: number) => void)[] = [];
    for (const side of [0, 1]) {
      const right = side === 1;
      const tone = str(right ? params.cream : params.teal, right ? '#F8F6D9' : '#6DFFFA');
      const progress = { value: 0 }, fill = { value: 0 }, alpha = { value: 0 };
      const edge = group(right ? 151 : -105, right ? -1 : 65, 0, ui);
      const vec = (x: number, y: number) => ({ value: new THREE.Vector2(x, y) });
      const stroke = plane(edge, 200, 98, 0, link, { progress,
        start: right ? vec(16, 76) : vec(181, 79), elbow: right ? vec(166, 42) : vec(21, 43),
        tip: right ? vec(169, 10) : vec(18, 13) });
      stroke.renderOrder = -4;
      const box = group(right ? 190.5 : -192.5, right ? -64.5 : .75, 12, ui);
      if (right) box.scale.set(197 / 209, 56 / 59, 1);
      plane(box, 209, 59, 0, panel, { tone: { value: new THREE.Color(tone) }, fillPixels: fill, alpha, rightHand: { value: right } }).renderOrder = -3;
      const icon = await scene.item(box, `icon${side + 1}`, right ? 23 : 20);
      icon.position.set(right ? -86 : 90, 15, 9);
      const word = str(params[`ability${side + 1}`], '').trim();
      const letters = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(word), ({ segment }) => {
        const glyph = ctx.text.create({ text: segment, font: fontOf(params.font), color: tone, size: 3.2, align: 'center' });
        box.add(glyph.object);
        return glyph;
      });
      const advance = Math.min(right ? 10.35 : 13.3, 155 / Math.max(1, letters.length));
      const left = right ? 97 - letters.length * advance : -96;
      meters.push((f: number) => {
        const m = meter(f, side, active, charge, other);
        progress.value = m.line;
        stroke.visible = m.line > 0;
        fill.value = m.fillPixels;
        alpha.value = m.panel;
        icon.visible = m.panel > 0;
        icon.scale.setScalar(m.panel);
        for (const [i, glyph] of letters.entries()) {
          const k = Math.min(1, Math.max(0, m.label * letters.length - i));
          glyph.object.visible = k > 0;
          glyph.setOpacity(k);
          const hop = Math.min(1, Math.max(0, (right ? f - 78 : f - 44) - i * 2.6) / 10);
          const rise = 4.5 * Math.sin(Math.PI * hop);
          glyph.object.position.set(left + advance * (i + .5) + (right ? advance * letters.length * (1 - m.label) : 0),
            14.5 + rise - (1 - k) * 11, 4);
          glyph.object.scale.set(Math.min(1.35, advance * 1.18 / Math.max(1, glyph.width)), 1.06, 1);
          glyph.object.rotation.z = .08 * Math.sin(i * 2.8);
        }
      });
    }
    return {
      duration: scene.duration, cutTime: null,
      update(t) {
        const { visible, f } = scene.sample(t);
        const p = pose(f);
        root.visible = visible && p.fade > 0;
        grade.enabled = root.visible;
        frame.value = f;
        bg.visible = p.cave > 0 || p.mist > 0;
        scale.value = p.roomScale;
        amount.value = p.cave;
        mist.value = p.mist;
        fade.value = p.fade;
        body.position.set(p.x - 320, 180 - p.y, 0);
        body.scale.setScalar(p.height);
        body.rotation.z = p.roll * Math.PI / 180;
        player.setPose({ bodyYaw: p.yaw, headYaw: -p.yaw * .76, headPitch: -4 + 3 * Math.sin(f * .027),
          parts: { head: { z: p.tilt }, rightArm: { x: -6 + p.armPitch, z: p.spread }, leftArm: { x: -4 - p.armPitch, z: -p.spread },
            rightLeg: { x: -4, z: p.stride }, leftLeg: { x: 3, z: -p.stride } } });
        ui.scale.setScalar(p.scale);
        for (const [i, { object }] of heading.letters.entries()) {
          const letter = letterPose(f, i, heading.letters.length);
          object.visible = letter.scale > 0;
          object.scale.setScalar(letter.scale);
          object.position.y = -letter.drop + .85 * Math.cos(i * 1.18);
        }
        for (const update of meters) update(f);
      },
      dispose: scene.dispose,
    };
  },
};
export default template;
