// 071 名牌 allay.builtin.nameplate（docs/templates/nameplate.md）。叠加层：下三分之一处一块名牌——
// 强调色的竖条先长出来，名称标签那种 25% 黑底从竖条后面展开，皮肤头像（脸 + 帽子层）弹出来，名字和一行说明滑进来；退出倒过来。
// 布局按界面像素，数值在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { fitScale, guiLayout } from '../../_lib/src/gui';
import { createGui, firstTexture, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { AVATAR, BAR, FACE, HAT, NAME_SCALE, PLATE_ALPHA, plateLayout, plateState, skinUv } from './layout';

/** 没有皮肤贴图时头像的颜色（默认皮肤的肤色附近） */
const FACE_FALLBACK = '#B4845C';
const DEFAULT_SKIN = 'minecraft:entity/player/wide/steve';
/** 1.19.3 之前默认皮肤在 entity/steve、entity/alex：原版默认皮肤按“新路径 → 旧路径”试 */
const LEGACY_SKINS: Readonly<Record<string, string>> = {
  'minecraft:entity/player/wide/steve': 'minecraft:entity/steve',
  'minecraft:entity/player/slim/alex': 'minecraft:entity/alex',
};

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.7), num(params.hold, 3), num(params.outDuration, 0.5));
    const right = params.side === 'right';
    const marginPx = Math.max(0, num(params.margin, 12));
    const nameText = str(params.name, '');
    const roleText = str(params.role, '');
    const hasRole = roleText.trim() !== '';

    // 先按 1 个设计单位一个界面像素量文字，定下名牌的宽，再按放得下的缩放建真正的文字
    const nameFont = fontOf(params.nameFont);
    const roleFont = fontOf(params.roleFont);
    const measure = (text: string, scale: number, font: typeof nameFont) => (text.trim() === '' ? 0 : ctx.text.create({ text, size: scale, align: 'left', font }).width);
    const plate = plateLayout(measure(nameText, NAME_SCALE, nameFont), hasRole ? measure(roleText, 1, roleFont) : 0, hasRole);
    const totalW = plate.width + BAR;
    const G = fitScale(stage, Math.max(1, num(params.guiScale, 6)), totalW + 2 * marginPx, plate.height + 2 * marginPx);
    const layout = guiLayout(stage, G);
    const gui = createGui(ctx, G);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);

    // 位置：下三分之一，底边离画面下沿至少 12% 的高度
    const bottom = Math.max(marginPx, Math.round(layout.height * 0.12));
    const top = layout.height - bottom - plate.height;
    const x0 = right ? layout.width - marginPx - BAR - plate.width : marginPx + BAR;
    const barX = right ? x0 + plate.width : x0 - BAR;

    // 底板和强调条（纯色，一次绘制）
    const bg = gui.quads(2, null, 0);
    bg.color(0, '#000000', PLATE_ALPHA * Math.min(1, Math.max(0, num(params.bgOpacity, 1))));
    bg.color(1, rgbOf(params.accent, '#FFAA00'));

    // 头像：皮肤的脸和帽子层正面，各 8 × 8 放大到 24 × 24
    const skinId = str(params.skin, DEFAULT_SKIN) || DEFAULT_SKIN;
    const legacy = LEGACY_SKINS[skinId];
    const skin = (await firstTexture(ctx, legacy ? [skinId, legacy] : [skinId]))?.texture ?? null;
    const face = gui.quads(2, skin, 1);
    if (skin) {
      const img = skin.image as { width?: number; height?: number } | null;
      const w = img?.width ?? 64;
      const h = img?.height ?? 64;
      face.uv(0, ...skinUv(FACE, w, h));
      face.uv(1, ...skinUv(HAT, w, h));
    } else {
      face.color(0, FACE_FALLBACK);
      face.hide(1);
    }

    // 文字：名称标签的字不带阴影（字体参数里可以打开）
    const name = nameText.trim() === '' ? null : ctx.text.create({ text: nameText, size: G * NAME_SCALE, color: rgbOf(params.nameColor, '#FFFFFF'), align: 'left', font: nameFont });
    const role = hasRole ? ctx.text.create({ text: roleText, size: G, color: rgbOf(params.roleColor, '#AAAAAA'), align: 'left', font: roleFont }) : null;
    if (name) gui.putText(name, x0 + plate.textX, top + plate.nameTop, 2);
    if (role) gui.putText(role, x0 + plate.textX, top + plate.roleTop, 2);
    const nameX = name ? name.object.position.x : 0;
    const roleX = role ? role.object.position.x : 0;

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.6) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = plateState(progress(t, win.in), progress(t, win.out));
        // 强调条从竖直中线往上下长；名牌从强调条那一边展开
        bg.rect(1, barX, top + (plate.height * (1 - s.bar)) / 2, BAR, plate.height * s.bar);
        const w = plate.width * s.plate;
        bg.rect(0, right ? x0 + plate.width - w : x0, top, w, plate.height);
        bg.commit();
        const size = AVATAR * s.avatar;
        const cx = x0 + plate.avatarX + AVATAR / 2;
        const cy = top + plate.avatarY + AVATAR / 2;
        for (let i = 0; i < 2; i++) face.rect(i, cx - size / 2, cy - size / 2, size, size);
        if (!skin) face.hide(1);
        face.commit();
        // 文字从强调条那一边滑进来
        const shift = (right ? -s.textShift : s.textShift) * G;
        if (name) {
          name.object.position.x = nameX + shift;
          name.setOpacity(s.text);
        }
        if (role) {
          role.object.position.x = roleX + shift;
          role.setOpacity(s.text);
        }
      },
      dispose() {
        bg.dispose();
        face.dispose();
      },
    };
  },
};

export default template;
