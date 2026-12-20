// C163 状态到期牌 allay.builtin.effect-expiry（docs/templates/effect-expiry.md）。
// 物品栏里那种状态效果条：左边效果图标，右边粉色的效果名和灰色的计时，从画面中心弹出、计时一直往上走，最后缩回中心。
// 节奏按参考片 115 的帧号逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { softRectTexture } from '../../_lib/src/soft-texture';
import { overlayWindows } from '../../_lib/src/timing';
import { refDurations, refFrameAt } from '../../_lib/src/ref-track';
import { FONT_PX, FONT_Y, rollingTime, SEG, formatDuration, ICON_LEFT, ICON_SIZE, NAME_TOP, PANEL_H, PANEL_W, poseAt, TEXT_LEFT, TIME_TOP, UNIT } from './layout';

/** 1.20.2 起物品栏里效果条的九宫格底板 */
const PANEL_SPRITE = 'minecraft:gui/sprites/container/inventory/effect_background';
/** 没有底板贴图时：黑描边、灰边、深灰底（参考片取的色） */
const PLAIN = { outline: 0x020202, border: 0x555555, fill: 0x1f1f1f } as const;
/** 计时最多几个字（h:mm:ss） */
const MAX_CHARS = 8;
const GLYPHS = '0123456789:';
/** 投影：比底板四边各大出 16 像素的柔和黑影 */
const SHADOW_SPREAD = 16;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const timing = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, timing.inDuration),
      num(params.hold, timing.hold), num(params.outDuration, timing.outDuration));
    const k = Math.min(stage.width / 1920, stage.height / 1080) * num(params.scale, 1);
    const from = Math.max(0, Math.round(num(params.from, 0)));
    const to = Math.max(0, Math.round(num(params.to, 3600)));

    const root = new THREE.Group();
    scene.add(root);
    const own: { dispose(): void }[] = [];
    const left = -PANEL_W / 2;
    const top = PANEL_H / 2;

    // 投影
    const shadowTex = softRectTexture(ctx, PANEL_H / (PANEL_H + 2 * SHADOW_SPREAD));
    const shadowGeo = new THREE.PlaneGeometry(PANEL_W + 2 * SHADOW_SPREAD, PANEL_H + 2 * SHADOW_SPREAD);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: num(params.shadow, 0.12), depthWrite: false });
    own.push(shadowTex, shadowGeo, shadowMat);
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.z = -2;
    root.add(shadow);

    // 底板：九宫格精灵（四角不变、四边照游戏平铺）；没有贴图时三层纯色块
    const panelTex = await ctx.resources.texture(PANEL_SPRITE, { optional: true });
    if (panelTex) {
      const panel = ctx.sprite.create(panelTex, { pixelSize: UNIT, nineSliceFill: 'tile' });
      panel.setSize(PANEL_W, PANEL_H);
      root.add(panel.object);
    } else {
      const layers: [number, number][] = [[PLAIN.outline, 0], [PLAIN.border, UNIT], [PLAIN.fill, 3 * UNIT]];
      layers.forEach(([color, inset], i) => {
        const geo = new THREE.PlaneGeometry(PANEL_W - 2 * inset, PANEL_H - 2 * inset);
        const mat = new THREE.MeshBasicMaterial({ color });
        own.push(geo, mat);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.z = i * 0.1;
        root.add(mesh);
      });
    }

    // 图标
    const iconId = str(params.effect, 'minecraft:mob_effect/luck');
    const iconTex = iconId.trim() === '' ? null : await ctx.resources.texture(iconId, { optional: true });
    const iconGeo = new THREE.PlaneGeometry(ICON_SIZE, ICON_SIZE);
    const iconMat = new THREE.MeshBasicMaterial(iconTex ? { map: iconTex, transparent: true, alphaTest: 0.1 } : { color: 0x3bc443 });
    own.push(iconGeo, iconMat);
    const icon = new THREE.Mesh(iconGeo, iconMat);
    icon.position.set(left + ICON_LEFT + ICON_SIZE / 2, 0, 1);
    root.add(icon);

    // 效果名：参考片的阴影是纯黑，不是游戏的“颜色 × 1/4”，所以阴影另画一份黑字
    const font = fontOf(params.font);
    const plainFont = { ...font, shadow: false };
    const nameText = str(params.name, 'Effect Name');
    const name = ctx.text.create({ text: nameText, size: FONT_PX, color: rgbOf(params.nameColor, '#FF6EFB'), align: 'left', font: plainFont });
    const stretch = FONT_Y / FONT_PX;
    const fitName = Math.min(1, (PANEL_W - TEXT_LEFT - 48) / Math.max(1, name.width));
    const nameY = top - NAME_TOP - name.height * stretch * fitName / 2;
    name.object.scale.set(fitName, stretch * fitName, 1);
    name.object.position.set(left + TEXT_LEFT, nameY, 3);
    root.add(name.object);
    if (font.shadow === true) {
      const nameShadow = ctx.text.create({ text: nameText, size: FONT_PX, color: '#000000', align: 'left', font: plainFont });
      nameShadow.object.scale.copy(name.object.scale);
      nameShadow.object.position.set(left + TEXT_LEFT + 14 * fitName, nameY - 14 * fitName, 2);
      root.add(nameShadow.object);
    }

    // 计时：每个位置预先建好 0–9 和冒号，按读数取用
    const timeColor = rgbOf(params.timeColor, '#777777');
    const slots: TextObject[][] = [];
    for (let i = 0; i < MAX_CHARS; i++) {
      const row: TextObject[] = [];
      for (const g of GLYPHS) {
        const t = ctx.text.create({ text: g, size: FONT_PX, color: timeColor, align: 'left', font: { ...font, shadow: false } });
        t.object.scale.y = stretch;
        t.object.visible = false;
        root.add(t.object);
        row.push(t);
      }
      slots.push(row);
    }
    const timeY = top - TIME_TOP - slots[0]![0]!.height * stretch / 2;

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win, from, to);
        root.visible = p.visible;
        if (!p.visible) return;
        root.scale.setScalar(k * p.scale);
        // 读数按帧取：运动模糊的子帧不在两个读数之间来回跳
        const tick = Math.round(t * stage.fps) / stage.fps;
        const q = poseAt(tick, win, from, to);
        const text = (params.rollSeconds === true
          ? rollingTime(refFrameAt(tick, win, SEG), from, to)
          : formatDuration(q.visible ? q.seconds : p.seconds)).slice(0, MAX_CHARS);
        let x = left + TEXT_LEFT;
        for (let i = 0; i < MAX_CHARS; i++) {
          const ch = i < text.length ? text[i]! : '';
          for (let g = 0; g < GLYPHS.length; g++) {
            const obj = slots[i]![g]!;
            const on = GLYPHS[g] === ch;
            obj.object.visible = on;
            if (on) obj.object.position.set(x, timeY, 3);
          }
          if (ch !== '') x += slots[i]![GLYPHS.indexOf(ch)]!.width;
        }
      },
      dispose() {
        for (const o of own) o.dispose();
        scene.remove(root);
      },
    };
  },
};

export default template;
