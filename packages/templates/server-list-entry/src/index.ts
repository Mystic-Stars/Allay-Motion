// 051 服务器条目 allay.builtin.server-list-entry（docs/templates/server-list-entry.md）。叠加层：多人游戏列表里的一条服务器：
// 先“检测中…”，检测完出现简介、人数和信号格；鼠标移上去图标变暗、出现加入箭头，点击后退出。只用公开的模板接口；版式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { anchorTopLeft, fitScale, type Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, parseFormatted, richText, str, type RichText } from '../../_lib/src/gui-kit';
import { eased, overlayWindows, progress } from '../../_lib/src/timing';
import { loadPiece, pieceBatch, type PieceBatch } from '../../_lib/src/ui-piece';
import {
  beats,
  BOX,
  CANT_CONNECT_COLOR,
  COUNT_RIGHT,
  COUNT_Y,
  HOVER_FILL,
  ICON,
  MOTD_COLOR,
  MOTD_Y,
  motdLines,
  NAME_Y,
  pingingFrame,
  pingLevel,
  playerCount,
  SELECT_FOCUSED,
  SELECT_INNER,
  SELECT_OUTER,
  SELECT_UNFOCUSED,
  STATUS_H,
  STATUS_W,
  STATUS_X,
  TEXT_X,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const ICONS_ATLAS = 'minecraft:gui/icons';
/** 进入、退出时移动的距离（界面像素） */
const SLIDE = 8;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3.5), num(params.outDuration, 0.25));
    const anchor: Anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const ping = Math.round(num(params.ping, 42));
    const reachable = ping >= 0;
    const hover = bool(params.hover, true);
    const beat = beats(win.in.end, win.out.start, num(params.pingTime, 0.8), hover, hover && bool(params.click, true));

    const G = Math.max(1, num(params.guiScale, 5));
    const margin = Math.max(0, num(params.margin, 10));
    const unit = fitScale(stage, G, BOX.w + 2 * margin, BOX.h + 2 * margin);
    const k = unit / G;
    const gui = createGui(ctx, G);
    gui.root.scale.setScalar(k);
    const rest = anchorTopLeft({ width: stage.width / unit, height: stage.height / unit }, anchor, BOX.w, BOX.h, anchor === 'center' ? 0 : margin);
    const ox = Math.round(rest.x - BOX.x);
    const oy = Math.round(rest.y - BOX.y);
    const slideDir = anchor.startsWith('top') ? -1 : 1;

    // 选中框：外圈白（有焦点）或灰，里面黑底
    const select = str(params.select, 'focused');
    const frame = select === 'none' ? null : gui.quads(2, null, 0);
    if (frame) {
      frame.rect(0, SELECT_OUTER[0], SELECT_OUTER[1], SELECT_OUTER[2], SELECT_OUTER[3]);
      frame.color(0, select === 'unfocused' ? SELECT_UNFOCUSED : SELECT_FOCUSED);
      frame.rect(1, SELECT_INNER[0], SELECT_INNER[1], SELECT_INNER[2], SELECT_INNER[3]);
      frame.color(1, '#000000');
      frame.commit();
    }

    // 图标：自己选的图片 → misc/unknown_server → 纯色
    const iconId = str(params.icon, '').trim();
    const iconTex = (iconId !== '' ? await ctx.resources.texture(iconId, { optional: true }) : null) ?? (await ctx.resources.texture('minecraft:misc/unknown_server', { optional: true }));
    const icon = gui.quads(1, iconTex, 1);
    icon.rect(0, 0, 0, ICON, ICON);
    if (!iconTex) icon.color(0, '#3A3A3A');
    icon.commit();

    // 悬停：图标上盖 0xA0909090，再画加入箭头（鼠标在图标右半边时是亮的那张）
    const hoverFill = gui.quads(1, null, 2);
    hoverFill.rect(0, 0, 0, ICON, ICON);
    hoverFill.color(0, HOVER_FILL.color, HOVER_FILL.alpha);
    hoverFill.commit();
    const joinPiece = await loadPiece(ctx, { sprite: 'minecraft:gui/sprites/server_list/join', atlas: { id: 'minecraft:gui/server_selection', region: [0, 0, 32, 32] }, plain: '#FFFFFF', plainAlpha: 0.25 });
    const joinHiPiece = await loadPiece(ctx, { sprite: 'minecraft:gui/sprites/server_list/join_highlighted', atlas: { id: 'minecraft:gui/server_selection', region: [0, 32, 32, 32] }, plain: '#FFFFFF', plainAlpha: 0.45 });
    const join = pieceBatch(gui, joinPiece, 1, 3);
    const joinHi = pieceBatch(gui, joinHiPiece, 1, 3);
    for (const b of [join, joinHi]) {
      b.draw(0, 0, 0, ICON, ICON);
      b.commit();
    }

    // 信号格：1.20.2 起 gui/sprites/server_list/{ping_1–5, pinging_1–5, unreachable} → 1.20.1 的 gui/icons
    // （检测中在 u = 10 那一列，第 i 帧 v = 176 + 8i；结果在 u = 0，l = 0 满格 … 4 一格，5 连不上）→ 纯色
    const status = new Map<string, PieceBatch>();
    const addStatus = async (key: string, sprite: string, region: readonly number[], plain: string) => {
      const batch = pieceBatch(gui, await loadPiece(ctx, { sprite, atlas: { id: ICONS_ATLAS, region }, plain }), 1, 1);
      batch.draw(0, STATUS_X, 0, STATUS_W, STATUS_H);
      batch.commit();
      batch.object.visible = false;
      status.set(key, batch);
    };
    for (let i = 1; i <= 5; i++) await addStatus(`pinging_${i}`, `minecraft:gui/sprites/server_list/pinging_${i}`, [10, 176 + 8 * (i - 1), STATUS_W, STATUS_H], '#AAAAAA');
    const level = pingLevel(ping);
    const resultKey = level === 0 ? 'unreachable' : `ping_${level}`;
    await addStatus(
      resultKey,
      level === 0 ? 'minecraft:gui/sprites/server_list/unreachable' : `minecraft:gui/sprites/server_list/ping_${level}`,
      [0, 176 + 8 * (level === 0 ? 5 : 5 - level), STATUS_W, STATUS_H],
      level === 0 ? '#AA0000' : level >= 4 ? '#55FF55' : level >= 2 ? '#FFFF55' : '#FF5555',
    );

    // 文字：名字白字；简介两行默认 #808080，可以写 § 格式码；人数数字灰色、斜杠深灰；都带阴影
    const plain = { bold: false, italic: false, underline: false, strikethrough: false };
    const nameFont = fontOf(params.nameFont);
    const motdFont = fontOf(params.motdFont);
    const put = (text: RichText, gx: number, gy: number) => gui.put(text.object, gx, gy + text.height / G / 2, 4);
    const nameSource = str(params.name, '').trim();
    const name = nameSource === '' ? null : richText(ctx, parseFormatted(nameSource, { ...plain, color: '#FFFFFF' }), G, nameFont, true);
    if (name) put(name, TEXT_X, NAME_Y);
    const pinging = richText(ctx, parseFormatted(str(params.pingingText, ''), { ...plain, color: MOTD_COLOR }), G, motdFont, true);
    put(pinging, TEXT_X, MOTD_Y[0]);
    const motdSource = reachable ? motdLines(str(params.motd, '')) : [str(params.cantConnectText, '')];
    const motd = motdSource.map((line, i) => {
      const text = richText(ctx, parseFormatted(line, { ...plain, color: reachable ? MOTD_COLOR : CANT_CONNECT_COLOR }), G, motdFont, true);
      put(text, TEXT_X, MOTD_Y[i] ?? MOTD_Y[1]);
      return text;
    });
    const count = reachable ? richText(ctx, parseFormatted(playerCount(num(params.players, 12), num(params.maxPlayers, 20)), { ...plain, color: MOTD_COLOR }), G, fontOf(params.countFont), true) : null;
    if (count) put(count, COUNT_RIGHT - Math.ceil(count.width / G), COUNT_Y);

    if (beat.clickAt !== null && typeof params.sound === 'string') ctx.audio.cue(params.sound, beat.clickAt, { gain: num(params.volume, 0.8) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 进入：从下面滑上来、淡入；退出：往下滑、淡出（游戏里列表是整屏一起出现的，这是这里加的）
        const a = progress(t, win.in) * (1 - progress(t, win.out));
        const slide = 1 - eased(t, win.in, ctx.ease.cubicOut) + eased(t, win.out, ctx.ease.cubicIn);
        gui.root.visible = a > 0;
        gui.root.position.set(-stage.width / 2 + ox * unit, stage.height / 2 - (oy + slideDir * SLIDE * slide) * unit, 0);

        frame?.setOpacity(a);
        icon.setOpacity(a);
        name?.setOpacity(a);

        // 检测中：简介那一行是“检测中…”，信号格来回闪；检测完：简介、人数、结果的信号格
        const loaded = t >= beat.loadAt;
        const statusKey = loaded ? resultKey : `pinging_${pingingFrame(t)}`;
        for (const [key, batch] of status) {
          batch.object.visible = key === statusKey;
          batch.setOpacity(a);
        }
        pinging.object.visible = !loaded;
        pinging.setOpacity(a);
        for (const m of motd) {
          m.object.visible = loaded;
          m.setOpacity(a);
        }
        if (count) {
          count.object.visible = loaded;
          count.setOpacity(a);
        }

        // 悬停和点击
        const hovered = beat.hoverAt !== null && t >= beat.hoverAt;
        const lit = beat.highlightAt !== null && t >= beat.highlightAt;
        hoverFill.object.visible = hovered;
        hoverFill.setOpacity(a);
        join.object.visible = hovered && !lit;
        joinHi.object.visible = hovered && lit;
        join.setOpacity(a);
        joinHi.setOpacity(a);
      },
      dispose() {
        frame?.dispose();
        icon.dispose();
        hoverFill.dispose();
        join.dispose();
        joinHi.dispose();
        for (const b of status.values()) b.dispose();
      },
    };
  },
};

export default template;
