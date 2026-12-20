import type { TemplateModule } from '@allay/template-sdk';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { armorOf, armorTextureId, buildArmor } from '../../_lib/src/controls/armor';
import { cardAt, frameStyle, glyphAt, irisAt, labelAt, sceneryScale, SEG } from './layout';
import { ARMOR_LIGHT, COOL, MASK, TRIM, VIEW } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const s = showcase(ctx, SEG);
    const count = num(ctx.params.count, 3), stop = num(ctx.params.stopAt, 3);
    const radius = { value: 0 }, f = { value: 0 };
    s.backdrop(MASK, { radius, f }, true);
    const zoom = { value: 1 };
    s.backdrop(VIEW, { zoom });
    // 单件盔甲走受光的穿戴外壳。整套盔甲由玩家材质处理自己的方向光。
    const keyLight = new ctx.THREE.PointLight(0xddeeff, 4, 0, 0);
    keyLight.position.set(-250, 340, 450);
    s.root.add(keyLight, new ctx.THREE.AmbientLight(0xd0e0ff, 1.8));
    const cards = await Promise.all(Array.from({ length: count }, async (_, i) => {
      const holder = s.group(0, 0);
      const ink = s.keep(s.quads(5, null, -65));
      holder.add(ink.object);
      // 边框和内底分开，边线不叠在内底上。
      ink.rect(0, -50, -83, 100, 1.3); ink.rect(1, -50, 81.7, 100, 1.3);
      ink.rect(2, -50, -81.7, 1.3, 163.4); ink.rect(3, 48.7, -81.7, 1.3, 163.4);
      ink.rect(4, -48.7, -81.7, 97.4, 163.4);
      const key = `slot${i + 1}`;
      const id = str(ctx.params[key], '').trim();
      const standard = id === ['minecraft:bow', 'minecraft:diamond_chestplate', 'minecraft:iron_sword'][i];
      const armor = armorOf(id);
      const handle = id && !armor ? await ctx.resources.item(id, { optional: true }) : null;
      const texture = armor ? await ctx.resources.texture(armorTextureId(armor.slot, armor.material), { optional: true }) : null;
      const leggings = i === 1 && standard && texture
        ? await ctx.resources.texture(armorTextureId('legs', 'diamond'), { optional: true }) : null;
      const player = leggings ? await ctx.resources.player(null, {
        hideBody: true, optional: true, pose: {
          bodyYaw: 33, headYaw: -5, headPitch: 4,
          parts: { leftArm: { z: -8 }, rightArm: { z: 8 }, leftLeg: { z: -7 }, rightLeg: { z: 7 } },
        },
        armor: { head: 'diamond', chest: 'diamond', legs: 'diamond', feet: 'diamond' },
      }) : null;
      const suitX = { value: 0 }, suitScale = { value: 0 };
      if (player) ctx.post(ARMOR_LIGHT, {
        suitX, suitScale, stageSpan: { value: new ctx.THREE.Vector2(ctx.stage.width / s.fit, ctx.stage.height / s.fit) },
      });
      if (handle || texture) {
        if (player) {
          // f160 的中卡放大 1.46 倍，脚底在局部中心下方约 48。
          player.object.scale.set(60, 50, 60);
          player.object.position.set(0.7, -51.4, 0);
          holder.add(player.object);
        } else if (armor && texture) {
          const own: { dispose(): void }[] = [];
          const shell = buildArmor(ctx, armor.slot, texture, armor.material === 'leather' ? '#A06540' : null, own);
          for (const resource of own) s.keep(resource);
          shell.scale.setScalar(armor.slot === 'head' ? 6 : 4.3);
          shell.rotation.set(.17, -.41, 0);
          holder.add(shell);
        } else if (handle) {
          const mount = s.group(0, 0, 0, holder);
          const icon = s.group(0, 0, 0, mount);
          const model = handle.single({ view: 'model', glint: false });
          const bow = i === 0;
          const size = standard ? (bow ? 107 : 110) : 82;
          model.scale.setScalar(size);
          icon.add(model);
          icon.rotation.set(.14, bow ? -.39 : .37, standard ? (bow ? .24 : .36) : 0);
          if (standard) {
            mount.scale.x = bow ? 1.10 : .99;
            mount.position.set(bow ? 0 : -3, bow ? -2 : 2.5, 0);
            // 平面物品厚 1/16 格。让银蓝反光和正面共用旋转中心。
            if (model instanceof ctx.THREE.Mesh && model.material instanceof ctx.THREE.MeshBasicMaterial && model.material.map) {
              s.plane(icon, size, size, size / 32 + .05, COOL, { tex: { value: model.material.map }, bow: { value: bow } });
            }
          }
        }
        const shadow = s.plane(holder, 88, 16, -32, `varying vec2 screen;
          void main(){vec2 p=(screen-.5)*2.;
            gl_FragColor=vec4(.01,.005,.02,.38*(1.-smoothstep(.12,1.,dot(p,p))));
            #include <colorspace_fragment>
          }`, {});
        shadow.position.y = player ? -54 : -67;
      } else if (id) {
        s.label(holder, key, 0, 0, 8, 78, '#BCD8FF', 'center', '?', 'font');
      }
      const text = str(ctx.params[`name${i + 1}`], '').trim();
      const label = s.group(0, 101.4, 2, holder);
      const parts = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text));
      let width = 0;
      const glyphs = parts.map(({ segment }, k) => {
        if (!segment.trim()) { width += 10; return null; }
        const glyph = s.keep(clipGlyph(ctx, {
          text: segment, size: 2.37, cells: 2, font: fontOf(ctx.params.font),
          top: '#87B6FF', bottom: '#4464EB', bevel: true, wideEdge: true, edgeLight: 1,
          shadow: { color: '#162344', offset: 1.45 },
        }));
        label.add(glyph.object);
        glyph.object.position.x = width + glyph.width / 2;
        width += glyph.width + 1.6;
        return { glyph, fraction: k / Math.max(1, parts.length - 1) };
      });
      width = Math.max(1, width - 1.6);
      label.scale.x = Math.min(1.025, 79.5 / width);
      label.position.x = -width * label.scale.x / 2 + 0.7;
      label.position.y -= 0.3;
      return (frame: number) => {
        const p = cardAt(frame, i, stop, count);
        // 过格时旧名和新名在各自卡片下面短暂交叠，静止时只有一张显示。
        const opacity = labelAt(p.x, p.focus, frame);
        label.visible = !!text && opacity > 0;
        for (const entry of glyphs) {
          if (!entry) continue;
          const pose = glyphAt(frame, entry.fraction);
          entry.glyph.object.position.y = -pose.drop / Math.max(p.scale, 0.1);
          entry.glyph.setOpacity(opacity * pose.opacity);
        }
        const style = frameStyle(p.focus);
        ink.object.scale.set(style.width, style.width, 1);
        for (let k = 0; k < 4; k++) ink.color(k, '#F2F7FF', style.edge);
        ink.color(4, '#070509', style.face);
        ink.commit();
        suitX.value = p.x;
        suitScale.value = p.scale;
        holder.visible = p.scale > 0;
        holder.scale.setScalar(p.scale);
        holder.position.set(p.x, 0, 115 * p.focus);
      };
    }));
    const trim = s.plane(s.root, 640, 360, 235, TRIM, { f });
    s.cue(22, 'moveSound', 'moveVolume'); s.cue(384, 'moveSound', 'moveVolume');
    if (stop > 1) { s.cue(126); s.cue(202); }
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const sample = s.sample(t);
        f.value = sample.f;
        zoom.value = sceneryScale(sample.f);
        radius.value = irisAt(sample.f);
        s.root.visible = sample.visible && sample.f < 407.5 && (sample.f >= 357 || radius.value > 0);
        trim.visible = sample.f >= 20;
        for (const pose of cards) pose(sample.f);
      },
    };
  },
};
export default template;
