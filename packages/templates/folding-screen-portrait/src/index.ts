import type { PlayerArmor, TemplateModule } from '@allay/template-sdk';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { armorOf } from '../../_lib/src/controls/armor';
import { showcase } from '../../_lib/src/showcase';
import { CUES, inspect, matOpacity, pose, SEG, vertical } from './layout';
import { mask, paper, rules } from './paper';

function headArmor(id: string): PlayerArmor {
  const piece = armorOf(id);
  if (piece?.slot !== 'head') return {};
  const material = piece.material;
  if (material === 'gold' || material === 'iron' || material === 'diamond' || material === 'netherite'
      || material === 'leather' || material === 'chainmail' || material === 'copper' || material === 'turtle_scute') {
    return Object.freeze({ head: material });
  }
  return {};
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const s = showcase(ctx, SEG);
    CUES.forEach((at, i) => s.cue(at, i ? `sound${i + 1}` : 'sound'));
    const aperture = { value: 0 }, radius = { value: 0 }, lean = { value: 0 };
    const foot = { value: 0 }, footX = { value: 0 }, alpha = { value: 0 }, reach = { value: 0 };
    const color = (key: string, fallback: string) => ({ value: new THREE.Color(rgbOf(params[key], fallback)) });
    const cut = s.backdrop(mask, {
      aperture, span: { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) },
      base: color('backdropColor', '#E4E4E4'),
    }, true);
    if (cut.material instanceof THREE.ShaderMaterial) cut.material.colorWrite = params.solidBackdrop === true;
    const armor = params.helmet === false ? {} : headArmor(str(params.helmetItem, 'minecraft:golden_helmet'));
    s.plane(s.root, 640, 360, -160, paper, {
      radius, lean, foot, footX, alpha, reach, hasHelmet: { value: 'head' in armor },
      sun: color('sun', '#FDD945'), rose: color('rose', '#FD9BC9'),
    }).renderOrder = -100;

    const skin = params.skin;
    const player = await ctx.resources.player(
      skin && typeof skin === 'object' && !Array.isArray(skin) && skin.source === 'user' && typeof skin.id === 'string'
        ? { source: 'user', id: skin.id, model: skin.model === 'slim' ? 'slim' : 'wide' }
        : skin && typeof skin === 'object' && !Array.isArray(skin) && skin.model === 'slim'
          ? { source: 'default', model: 'slim' } : null,
      { optional: true, armor },
    );
    // 在局部合成内先解决手臂与身体的遮挡，再对整个人物做透明度和景深变化。
    const portrait = ctx.compositions.create({ width: 272 * s.fit, height: 330 * s.fit });
    portrait.object.position.set(-140, 0, 0);
    portrait.object.scale.setScalar(1 / s.fit);
    s.root.add(portrait.object);
    const actor = s.group(0, 0, 0, portrait.scene);
    actor.scale.setScalar(s.fit);
    const body = s.group(0, 0, 0, actor);
    const waist = s.group(0, -75, 0, body);
    if (player) {
      player.object.scale.set(106, 111, 106);
      player.object.position.y = -75;
      waist.add(player.object);
    }

    const columns = s.group(0, 0, 115);
    const line = { value: 0 }, tag = { value: 0 }, border = { value: 0 }, note = { value: 0 };
    const divider = { value: 0 }, outline = { value: 0 }, picture = { value: 0 };
    const photoOffset = { value: 0 }, matAlpha = { value: 0 }, button = { value: 0 };
    const image = await loadImage(ctx, params.picture);
    const [u, v, r, b] = coverUv(image?.aspect ?? 1, 190 / 134);
    const ink = rgbOf(params.ink, '#111012');
    const overlay = s.plane(columns, 640, 360, 0, rules, {
      line, tag, border, note, picture, photoOffset, button, matAlpha, rules: divider, outline,
      ink: color('ink', ink), loaded: { value: !!image }, image: { value: image?.texture ?? null },
      startUv: { value: new THREE.Vector2(u, v) }, deltaUv: { value: new THREE.Vector2(r - u, b - v) },
    });
    overlay.renderOrder = 10;

    // 以墨迹边界定位，不把字体行高和字面高度混用。导入矢量字体也按足够的分辨率栅格化。
    function label(key: string, x: number, y: number, w: number, h: number, tint = ink, text = str(params[key], '')) {
      const style = fontOf(params.font);
      const bold = key === 'title' || key === 'line' || key === 'button';
      const options = { text: text.trim() || ' ', size: 6, font: { ...style, bold: style.bold || bold } };
      const part = ctx.text.create({ ...options, color: tint, align: 'center' });
      const bitmap = ctx.text.rasterize({ ...options, cells: 2 });
      let x0 = bitmap.width, y0 = bitmap.height, x1 = 0, y1 = 0;
      for (let i = 0; i < bitmap.data.length; i++) {
        if (!bitmap.data[i]) continue;
        const col = i % bitmap.width, row = Math.floor(i / bitmap.width);
        x0 = Math.min(x0, col);
        y0 = Math.min(y0, row);
        x1 = Math.max(x1, col + 1);
        y1 = Math.max(y1, row + 1);
      }
      const sx = part.width / Math.max(1, bitmap.width);
      const sy = part.height / Math.max(1, bitmap.height);
      const scaleY = h / Math.max(1, (y1 - y0) * sy);
      const scaleX = Math.min(2 * scaleY, w / Math.max(1, (x1 - x0) * sx));
      const holder = s.group(x - 320, y - 180, 2, columns);
      holder.add(part.object);
      part.object.scale.set(scaleX, scaleY, 1);
      part.object.position.set((bitmap.width - x0 - x1) * sx * scaleX / 2,
        (y0 + y1 - bitmap.height) * sy * scaleY / 2, 0);
      part.object.traverse(node => { node.renderOrder = 15; });
      return { holder, line: part, x: x - 320, y: 180 - y };
    }
    const serial = label('serial', 39.7, 29.4, 33.5, 12.6, '#555555');
    const title = label('title', 472.2, 43.7, 59.2, 8.3);
    const kanji = label('kanji', 449.1, 55.5, 12.4, 5.8);
    const subtitle = label('line', 485.4, 72.6, 88.9, 7.5);
    const detail = label('note', 470.5, 83.7, 57.5, 5.8);
    const action = label('button', 575.5, 268.2, 78.8, 8.2, '#FFFFFF');
    const footer = label('footer', 597.2, 317.4, 44.5, 7, '#A2A2A2');
    const author = label('author', 606.2, 334.6, 30, 6.6, '#454545');
    const date = label('date', 389.8, 179.2, 38.1, 5.8);
    date.holder.rotation.z = -Math.PI / 2;
    const captions = [label('role', 389.8, 80.6, 14, 6), label('role', 389.8, 275, 14, 6)];
    for (const caption of captions) caption.holder.rotation.z = -Math.PI / 2;
    const name = str(params.name, '').trim();
    const names = vertical(name)
      ? Array.from(name).map((c, i) => label('name', 32, 227 + (i - (name.length - 1) / 2) * 9.6, 7, 6.7, ink, c))
      : [label('name', 32, 227, 29, 8)];
    const motto = str(params.motto, '').trim().split(/\s+/u);
    const sidebar = [...names, label('day', 30.6, 265, 14, 5.6), label('year', 32, 273.6, 17, 5),
      label('stamp', 30, 283, 13, 5.6),
      ...motto.slice(0, 3).map((word, i) => label('motto', 32, 330 + i * 5, 21, 3.9, '#FFFFFF',
        i === 2 ? motto.slice(2).join(' ') : word))];
    const turn = num(params.foldAngle, 22);
    return {
      duration: s.duration, cutTime: null,
      update(t) {
        const { visible, f, frame } = s.sample(t);
        const p = inspect(f), q = pose(f, turn);
        // 圆幕边缘在快速打开的 f8–12 仍清晰，身体和字牌保留连续子帧。
        const circles = inspect(frame);
        s.root.visible = visible && (circles.aperture > 0 || params.solidBackdrop === true);
        aperture.value = circles.aperture;
        radius.value = circles.radius;
        alpha.value = player ? q.alpha : 0;
        reach.value = Math.max(0, Math.min(1, (q.rightArm.y - 12) / 63));
        lean.value = q.lean;
        foot.value = q.foot;
        footX.value = q.x;
        portrait.object.visible = alpha.value > 0;
        portrait.setOpacity(alpha.value);
        portrait.setEffects({ blur: q.blur * s.fit, brightness: .065 });
        body.position.set(q.x - 180, 180 - q.foot, 0);
        waist.rotation.z = q.lean * Math.PI / 180;
        body.rotation.x = .108;
        // 保留皮肤和头盔的立体厚度，收窄正投影视图中角色的横向跨度。
        body.scale.x = .94;
        player?.setPose({
          bodyYaw: q.yaw, headYaw: -5, headPitch: 1,
          parts: {
            rightArm: q.rightArm, leftArm: q.leftArm,
            rightLeg: { z: q.lean + 2.2 }, leftLeg: { z: q.lean - 2.2 }, head: { z: q.lean * .38 },
          },
        });
        columns.position.x = p.shift;
        line.value = p.line;
        divider.value = p.rules;
        tag.value = p.tag;
        outline.value = p.outline;
        border.value = p.border;
        note.value = p.note;
        picture.value = p.picture;
        matAlpha.value = matOpacity(f);
        button.value = p.button;
        photoOffset.value = p.photoOffset;
        serial.holder.position.x = serial.x + p.serialOffset;
        serial.line.setOpacity(p.serial);
        title.holder.position.y = title.y - 9 * (1 - p.heading);
        title.line.setOpacity(Math.min(1, 3 * p.heading));
        kanji.line.setOpacity(Math.max(0, 2 * p.heading - 1));
        subtitle.line.setOpacity(Math.min(1, 1.6 * p.note));
        detail.line.setOpacity(p.note);
        action.holder.position.x = action.x + p.photoOffset + (1 - p.button) * 12;
        action.line.setOpacity(p.button);
        for (const part of sidebar) part.line.setOpacity(Math.max(0, (p.tag - .3) / .7));
        for (const part of captions) part.line.setOpacity(p.heading);
        date.line.setOpacity(p.rules);
        footer.line.setOpacity(p.note);
        author.line.setOpacity(p.note);
      },
      dispose: s.dispose,
    };
  },
};

export default template;
