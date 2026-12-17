// D007 状态栏 allay.builtin.dungeons-hud-bar（docs/templates/dungeons-hud-bar.md）。叠加层：
// 屏幕底部居中的整条状态栏（一代单人）：中间的心形生命容器（液面高度是血量）、左边三个神器格和灵魂条、右边的药水格、等级和经验条、箭数，
// 最左的附魔点。血量在某一刻变化：掉血时四周闪红，低血量时四周红色暗角像心跳一样脉动。
// 只用公开的模板接口；版式和公式在 layout.ts（纯函数）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { bool, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { PANEL_FALLBACK, PANEL_TEXTURES } from '../../_lib/src/dungeons/panel';
import {
  ARROW,
  ARTIFACT_X,
  barBlock,
  EMERALD,
  HEART_H,
  HEART_SCALE,
  HEART_W,
  HEART_X,
  HEART_Y,
  healthAt,
  hurtFlash,
  KEY_BOTTOM,
  LEVEL,
  LIQUID_BOTTOM,
  LIQUID_TOP,
  liquidY,
  lowHealthPulse,
  PANEL,
  PANEL_ART,
  POINT,
  POTION_X,
  SLOT,
  SLOT_Y,
  SOUL_BAR,
  SOUL_ICON,
  surfaceBand,
} from './layout';

/** 液面主体按高度分几条画渐变（顶 → 底的颜色照单人截图满血时 984、1014、1041 行） */
const BODY = [
  [0, '#c03948'],
  [0.5, '#bc374a'],
  [1, '#ab3650'],
] as const;
const STRIPS = 6;
const XP_ROWS = ['#b284e7', '#b97afd', '#bc7bfb', '#b381e2'];
const READY_LEVELS = [0xff, 0xf9, 0xe5, 0xce, 0xbc, 0x9a, 0x81, 0x3f, 0x13];

const lerpHex = (a: string, b: string, u: number) => {
  const pa = [1, 3, 5].map((i) => Number.parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => Number.parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i]! - v) * u).toString(16).padStart(2, '0')).join('')}`;
};
const bodyColor = (u: number, main: string) => {
  // 主色可调：按“参考主色 #bd3849 → 用户主色”的比例换算
  const base = u <= 0.5 ? lerpHex(BODY[0][1], BODY[1][1], u / 0.5) : lerpHex(BODY[1][1], BODY[2][1], (u - 0.5) / 0.5);
  if (main.toLowerCase() === '#bd3849') return base;
  const ref = [0xbd, 0x38, 0x49];
  const m = [1, 3, 5].map((i) => Number.parseInt(main.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => Number.parseInt(base.slice(i, i + 2), 16));
  return `#${b.map((v, i) => Math.max(0, Math.min(255, Math.round((v * m[i]!) / ref[i]!))).toString(16).padStart(2, '0')).join('')}`;
};

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.4), num(params.hold, 3.5), num(params.outDuration, 0.4));
    const block = barBlock(stage, num(params.scale, 1));
    const k = block.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(block.x(0), block.y(0), 0);
    // 整屏的红色暗角：另一套界面坐标，1 单位 = 1 设计单位，原点在舞台左上角
    const screen = createGui(ctx, 1);
    screen.root.position.set(-stage.width / 2, stage.height / 2, -1);

    const dtex = (id: string, linear = true) => ctx.resources.texture(`allay:dungeons/${id}`, { optional: true, ...(linear ? { filter: 'linear' as const } : {}) });
    const mtex = (id: string) => ctx.resources.texture(`minecraft:${id}`, { optional: true });
    const [panelTex, slotTex, frameTex, maskTex, vignetteTex, soulTrackTex, soulFillTex, soulIconTex, pointTex, potionTex, overlayTex, arrowTex] = await Promise.all([
      dtex(PANEL_TEXTURES.hudBar.slice('allay:dungeons/'.length)),
      dtex(PANEL_TEXTURES.artifactSlot.slice('allay:dungeons/'.length)),
      dtex('hud/health_frame'),
      dtex('hud/health_mask'),
      dtex('hud/low_health_vignette'),
      dtex('hud/soul_gauge_frame', false),
      dtex('hud/soul_gauge_fill', false),
      dtex('icons/soul_lit', false),
      dtex('icons/enchant_point', false),
      mtex('item/potion'),
      mtex('item/potion_overlay'),
      mtex('item/arrow'),
    ]);
    const [counterTex, emeraldTex] = await Promise.all([dtex(PANEL_TEXTURES.counter.slice('allay:dungeons/'.length)), mtex('item/emerald')]);

    // ---- 底板：九宫格手拆成三块（左 44、中间拉伸、右 22 个美术像素）
    const panel = gui.quads(3, panelTex, 0);
    const midW = PANEL.w - PANEL_ART.left - PANEL_ART.right;
    panel.rect(0, PANEL.x, PANEL.y, PANEL_ART.left, PANEL.h);
    panel.rect(1, PANEL.x + PANEL_ART.left, PANEL.y, midW, PANEL.h);
    panel.rect(2, PANEL.x + PANEL.w - PANEL_ART.right, PANEL.y, PANEL_ART.right, PANEL.h);
    const u1 = PANEL_ART.left / PANEL_ART.w;
    const u2 = (PANEL_ART.w - PANEL_ART.right) / PANEL_ART.w;
    panel.uv(0, 0, 0, u1, 1);
    panel.uv(1, u1, 0, u2, 1);
    panel.uv(2, u2, 0, 1, 1);
    if (!panelTex) for (let i = 0; i < 3; i++) panel.color(i, PANEL_FALLBACK);
    panel.commit();

    // ---- 格子：三个神器格、药水格
    const slotXs = [...ARTIFACT_X, POTION_X];
    const slots = gui.quads(4, slotTex, 0.1);
    slotXs.forEach((x, i) => {
      slots.rect(i, x, SLOT_Y, SLOT, SLOT);
      if (!slotTex) slots.color(i, PANEL_FALLBACK);
    });
    slots.commit();
    const ICON = 46;
    const itemQuad = async (id: string, x: number) => {
      const m = /^([a-z0-9_.-]+):([a-z0-9_./-]+)$/.exec(id.trim());
      const tex = m ? await ctx.resources.texture(`${m[1]}:item/${m[2]}`, { optional: true }) : null;
      if (!tex) return null;
      const q = gui.quads(1, tex, 0.2);
      q.rect(0, x + (SLOT - ICON) / 2, SLOT_Y + (SLOT - ICON) / 2, ICON, ICON);
      q.commit();
      return q;
    };
    const artifacts = await Promise.all([params.artifact1, params.artifact2, params.artifact3].map((v, i) => itemQuad(str(v, ''), ARTIFACT_X[i]!)));
    // 药水：瓶子加染色的液体（治疗药水的红）
    const potionBottle = potionTex ? gui.quads(1, potionTex, 0.21) : null;
    const potionLiquid = overlayTex ? gui.quads(1, overlayTex, 0.2) : null;
    for (const q of [potionBottle, potionLiquid]) q?.rect(0, POTION_X + (SLOT - ICON) / 2, SLOT_Y + (SLOT - ICON) / 2, ICON, ICON);
    potionLiquid?.color(0, rgbOf(params.potionColor, '#F82423'));
    for (const q of [potionBottle, potionLiquid]) q?.commit();
    // 药水冷却：灰、白线、好了时的白闪
    const cover = gui.quads(3, null, 0.3);
    const INSET = 5.3;
    const inner = SLOT - 2 * INSET;

    // ---- 心形：框、液面（遮罩贴图按行裁）、受伤时液面上的白闪
    const frame = gui.quads(1, frameTex, 0.4);
    frame.rect(0, HEART_X, HEART_Y, HEART_W, HEART_H);
    if (!frameTex) frame.color(0, '#393839');
    frame.commit();
    const liquid = gui.quads(STRIPS + 5 + 1, maskTex, 0.5);
    const main = rgbOf(params.liquidColor, '#BD3849');
    const band = surfaceBand(main);
    for (let i = 0; i < STRIPS; i++) liquid.color(i, bodyColor((i + 0.5) / STRIPS, main));
    band.forEach((c, i) => liquid.color(STRIPS + i, c));
    const heartRow = (i: number, y0: number, y1: number) => {
      // 贴图像素 y0–y1（110 高）这一段
      if (y1 - y0 <= 0.01) return liquid.hide(i);
      liquid.rect(i, HEART_X, HEART_Y + y0 * HEART_SCALE, HEART_W, (y1 - y0) * HEART_SCALE);
      liquid.uv(i, 0, y0 / 110, 1, y1 / 110);
    };

    // ---- 灵魂条
    const souls = Math.max(0, Math.min(1, num(params.souls, 0.85)));
    const soulTrack = gui.quads(1, soulTrackTex, 0.1);
    soulTrack.rect(0, SOUL_BAR.x, SOUL_BAR.y, SOUL_BAR.w, 4);
    if (!soulTrackTex) soulTrack.color(0, '#383738');
    const soulFill = gui.quads(1, soulFillTex, 0.2);
    if (souls > 0) soulFill.rect(0, SOUL_BAR.x, SOUL_BAR.y, SOUL_BAR.w * souls, 5);
    if (!soulFillTex) soulFill.color(0, '#46cbd7');
    const soulIcon = gui.quads(1, soulIconTex, 0.2);
    soulIcon.rect(0, SOUL_ICON.x, SOUL_ICON.y, SOUL_ICON.w, SOUL_ICON.h);
    if (!soulIconTex) soulIcon.color(0, '#ffffff');
    for (const q of [soulTrack, soulFill, soulIcon]) q.commit();

    // ---- 等级和经验条
    const xp = Math.max(0, Math.min(1, num(params.xp, 0.75)));
    const xpBar = gui.quads(1 + XP_ROWS.length, null, 0.1);
    xpBar.rect(0, LEVEL.barX, LEVEL.barY, LEVEL.barW, XP_ROWS.length);
    xpBar.color(0, '#454545');
    XP_ROWS.forEach((c, i) => {
      if (xp > 0) xpBar.rect(1 + i, LEVEL.barX, LEVEL.barY + i, LEVEL.barW * xp, 1);
      xpBar.color(1 + i, c);
    });
    xpBar.commit();

    // ---- 附魔点、箭
    const point = gui.quads(1, pointTex, 0.2);
    point.rect(0, POINT.x, POINT.y, POINT.w, POINT.h);
    if (!pointTex) point.color(0, '#cf98d9');
    point.commit();
    const showArrows = bool(params.showArrows, true);
    const arrow = showArrows && arrowTex ? gui.quads(1, arrowTex, 0.2) : null;
    arrow?.rect(0, ARROW.cx - ARROW.size / 2, ARROW.cy - ARROW.size / 2, ARROW.size, ARROW.size);
    arrow?.commit();

    // ---- 绿宝石方块（同 D010）
    const showEmeralds = bool(params.showEmeralds, true);
    const counter = showEmeralds ? gui.quads(1, counterTex, 0.1) : null;
    counter?.rect(0, EMERALD.x, EMERALD.y, EMERALD.w, EMERALD.h);
    if (counter && !counterTex) counter.color(0, PANEL_FALLBACK);
    counter?.commit();
    const emerald = showEmeralds && emeraldTex ? gui.quads(1, emeraldTex, 0.2) : null;
    emerald?.rect(0, EMERALD.iconCx - EMERALD.icon / 2, EMERALD.iconCy - EMERALD.icon / 2, EMERALD.icon, EMERALD.icon);
    emerald?.commit();

    // ---- 文字：键位、等级、箭数、附魔点数、绿宝石数
    const numFont = fontOf(params.numberFont);
    const keyFont = fontOf(params.keyFont);
    const texts: TextObject[] = [];
    const text = (s: string, size: number, color: string, align: 'left' | 'right', font: ReturnType<typeof fontOf>, gx: number, gy: number) => {
      if (!s) return;
      const t = ctx.text.create({ text: s, size: size * k, color, align, font });
      gui.put(t.object, gx, gy, 1);
      texts.push(t);
    };
    const keys = str(params.keyLabels, '1 2 3 E').trim().split(/\s+/);
    slotXs.forEach((x, i) => {
      const s = keys[i] ?? '';
      if (!s) return;
      const t = ctx.text.create({ text: s, size: 2 * k, color: '#FFFFFF', align: 'right', font: keyFont });
      gui.put(t.object, x + SLOT, KEY_BOTTOM - t.height / k / 2, 1);
      texts.push(t);
    });
    text('LV', 1.1, '#B4B4B4', 'left', { ...numFont, bold: false }, LEVEL.labelX, LEVEL.labelY);
    text(String(Math.max(0, Math.round(num(params.level, 28)))), 2.1, '#FFFFFF', 'left', numFont, LEVEL.numX, LEVEL.numY);
    if (showArrows) text(String(Math.max(0, Math.round(num(params.arrows, 425)))), 2, '#FFFFFF', 'left', numFont, ARROW.numX, ARROW.numY);
    if (showEmeralds)
      text(String(Math.max(0, Math.round(num(params.emeralds, 1637)))).replace(/\B(?=(\d{3})+(?!\d))/g, ','), 2, '#FFFFFF', 'left', { ...numFont, shadow: true }, EMERALD.numX, EMERALD.numY);
    text(String(Math.max(0, Math.round(num(params.enchantPoints, 1)))), 2, '#FFFFFF', 'left', numFont, POINT.x + POINT.w + 7, POINT.y + POINT.h / 2);

    // ---- 整屏红色暗角
    const vignette = screen.quads(1, vignetteTex, 0);
    vignette.rect(0, 0, 0, stage.width, stage.height);
    if (!vignetteTex) vignette.hide(0);

    // ---- 时间
    const from = num(params.healthFrom, 1);
    const to = num(params.healthTo, 0.35);
    const changeAt = win.in.end + num(params.changeAt, 0.8);
    const hurt = to < from;
    const pulse = bool(params.lowHealthPulse, true);
    const cooling = str(params.potion, 'ready') === 'cooling';
    const readyAt = win.in.end + num(params.potionReadyAt, 2.4);
    const coolStart = win.in.start;
    if (hurt && typeof params.hurtSound === 'string') ctx.audio.cue(params.hurtSound, changeAt, { gain: num(params.volume, 0.8) });

    const quads = [panel, slots, cover, counter, emerald, frame, liquid, soulTrack, soulFill, soulIcon, xpBar, point, arrow, potionBottle, potionLiquid, ...artifacts];

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        const h = healthAt(t, from, to, changeAt);
        // 液面：主体分条（按心形里的固定高度分，颜色随高度），每条裁到液面以下；最上面 5 行亮带
        const ly = h <= 0 ? LIQUID_BOTTOM : liquidY(h);
        const span = (LIQUID_BOTTOM - LIQUID_TOP) / STRIPS;
        for (let i = 0; i < STRIPS; i++) {
          const y0 = Math.max(ly + 5, LIQUID_TOP + i * span);
          const y1 = LIQUID_TOP + (i + 1) * span;
          if (i === STRIPS - 1) heartRow(i, Math.min(y0, 110), 110);
          else heartRow(i, Math.min(y0, y1), y1);
        }
        for (let j = 0; j < 5; j++) {
          const y = ly + j;
          if (h <= 0 || y >= 110) liquid.hide(STRIPS + j);
          else heartRow(STRIPS + j, y, Math.min(110, y + 1));
        }
        const fl = hurt ? hurtFlash(t - changeAt) : 0;
        if (fl > 0 && h > 0) {
          heartRow(STRIPS + 5, ly, 110);
          liquid.color(STRIPS + 5, '#ffffff', 0.6 * fl);
        } else liquid.hide(STRIPS + 5);
        liquid.commit();

        // 四周的红：掉血时闪一下，低血量时脉动
        const red = Math.max(0.85 * fl, pulse ? lowHealthPulse(t, h) : 0);
        vignette.setOpacity(a * red);

        // 药水冷却
        for (let i = 0; i < 3; i++) cover.hide(i);
        if (cooling) {
          const x0 = POTION_X + INSET;
          if (t < readyAt) {
            const p = Math.min(1, Math.max(0, (t - coolStart) / Math.max(0.05, readyAt - coolStart)));
            const lineY = SLOT_Y + INSET + inner * p;
            cover.rect(0, x0, lineY, inner, SLOT_Y + INSET + inner - lineY);
            cover.color(0, '#353535', 0.88);
            cover.rect(1, x0, lineY - 1, inner, 2);
            cover.color(1, '#ffffff', 1);
          } else {
            const f = (t - readyAt) / 0.08;
            const i = Math.floor(f);
            if (i < READY_LEVELS.length - 1) {
              const v = READY_LEVELS[i]! + (READY_LEVELS[i + 1]! - READY_LEVELS[i]!) * (f - i);
              cover.rect(2, x0, SLOT_Y + INSET, inner, inner);
              cover.color(2, '#ffffff', Math.max(0, (v - 0x13) / (0xff - 0x13)));
            }
          }
        }
        cover.commit();

        for (const q of quads) q?.setOpacity(a);
        for (const tx of texts) tx.setOpacity(a);
      },
      dispose() {
        for (const q of [...quads, vignette]) q?.dispose();
      },
    };
  },
};

export default template;
