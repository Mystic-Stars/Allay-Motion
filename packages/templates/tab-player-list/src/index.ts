// 050 玩家列表 allay.builtin.tab-player-list（docs/templates/tab-player-list.md）。叠加层：按住 Tab 时顶部的玩家列表，
// 每行头像、名字、信号格，上下可以有页眉页脚；可以一个一个加入。只用公开的模板接口；版式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { anchorTopLeft, fitScale, type Anchor } from '../../_lib/src/gui';
import { bool, createGui, firstTexture, fontOf, num, parseFormatted, plainText, richText, str, type Quads, type RichText } from '../../_lib/src/gui-kit';
import { eased, overlayWindows, progress } from '../../_lib/src/timing';
import { loadPiece, pieceBatch, type PieceBatch } from '../../_lib/src/ui-piece';
import {
  BACKGROUND,
  centeredX,
  DEFAULT_SKINS,
  defaultSkinIndex,
  displayOrder,
  FACE,
  HAT,
  HEAD,
  HEAD_ADVANCE,
  HEAD_PLAIN,
  joinTimes,
  parsePlayers,
  PING_FROM_RIGHT,
  PING_H,
  PING_W,
  pingLevel,
  presentAt,
  ROW_FILL,
  ROW_FILL_H,
  rowReveal,
  SKIN_SIZE,
  tabLayout,
  type TabLayout,
} from './layout';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 进入、退出时整块移动的距离（界面像素） */
const SLIDE = 8;
/** 新加入的一行淡入的时长（秒） */
const JOIN_FADE = 0.15;
/** 用户皮肤参数的个数 */
const SKIN_PARAMS = 8;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3), num(params.outDuration, 0.25));
    const anchor: Anchor = ANCHORS.find((a) => a === params.anchor) ?? 'top';
    const G = Math.max(1, num(params.guiScale, 5));
    const players = parsePlayers(str(params.players, ''));
    const total = players.length;
    const join = bool(params.joinOrder, false) && total > 1;
    const times = join ? joinTimes(total, win.in.end, win.out.start, num(params.joinDelay, 0.4), num(params.joinInterval, 0.35)) : null;

    const gui = createGui(ctx, G);
    const base = { color: '#FFFFFF', bold: false, italic: false, underline: false, strikethrough: false };
    const nameFont = fontOf(params.nameFont);
    const textFont = fontOf(params.headerFont);

    // 名字（白字带阴影，可以写 § 格式码，例如队伍颜色）
    const names: RichText[] = players.map((p) => {
      const text = richText(ctx, parseFormatted(p.name, base), G, nameFont, true);
      gui.root.add(text.object);
      return text;
    });
    const nameW = names.map((t) => t.width / G);

    // 页眉、页脚：多行，每行居中；空行只占位置
    const block = (source: string) => {
      const lines = source.replace(/\s+$/, '') === '' ? [] : source.replace(/\s+$/, '').split('\n');
      return lines.map((line) => (line.trim() === '' ? null : richText(ctx, parseFormatted(line.replace(/\s+$/, ''), base), G, textFont, true)));
    };
    const header = block(str(params.header, ''));
    const footer = block(str(params.footer, ''));
    const widthsOf = (lines: (RichText | null)[]) => lines.map((t) => (t ? t.width / G : 0));
    const headerW = widthsOf(header);
    const footerW = widthsOf(footer);
    for (const t of [...header, ...footer]) if (t) gui.root.add(t.object);

    // 每个人数下的排法和顺序（游戏按名字不分大小写排序；逐个加入时新的人会插到中间）
    const sort = bool(params.sortNames, true);
    const plainNames = players.map((p) => plainText(p.name));
    const forced = Math.max(0, Math.round(num(params.columns, 0)));
    const guiW0 = Math.floor(stage.width / G);
    const layouts: TabLayout[] = [];
    const orders: number[][] = [];
    for (let n = 0; n <= total; n++) {
      const order = displayOrder(plainNames, Array.from({ length: n }, (_, i) => i), sort);
      orders.push(order);
      layouts.push(tabLayout(order.map((i) => nameW[i]!), headerW, footerW, guiW0, forced));
    }
    // 放不下时整体缩小：按最大的那一种排法算
    const maxW = Math.max(...layouts.map((l) => l.box.w));
    const maxH = Math.max(...layouts.map((l) => l.box.h));
    const margin = Math.max(0, num(params.margin, 9));
    const unit = fitScale(stage, G, maxW + 2 * margin, maxH + 2 * margin);
    const k = unit / G;
    gui.root.scale.setScalar(k);
    const guiW = stage.width / unit;
    const guiH = stage.height / unit;

    // 底：页眉、列表、页脚三块 0x80000000；每行 0x20FFFFFF
    const bg = gui.quads(3, null, 0);
    for (let i = 0; i < 3; i++) bg.color(i, BACKGROUND.color, BACKGROUND.alpha);
    const rows = gui.quads(Math.max(1, total), null, 0.5);

    // 头像：自己选的皮肤（第 i 行用第 i 张）→ 默认皮肤（名字就是默认皮肤名时用它，否则按名字轮换）→ 纯色
    const skinOf = new Map<string, Texture | null>();
    const loadSkin = async (key: string, ids: string[]) => {
      if (!skinOf.has(key)) skinOf.set(key, (await firstTexture(ctx, ids))?.texture ?? null);
      return skinOf.get(key) ?? null;
    };
    const headKeys: string[] = [];
    for (const [i, p] of players.entries()) {
      const own = i < SKIN_PARAMS ? str(params[`skin${i + 1}`], '').trim() : '';
      if (own !== '' && (await loadSkin(own, [own]))) {
        headKeys.push(own);
        continue;
      }
      const d = defaultSkinIndex(plainText(p.name));
      const name = DEFAULT_SKINS[d]!;
      const key = `default:${name}`;
      // 1.19.3 起九个默认皮肤在 entity/player/wide/；更早只有 entity/steve、entity/alex
      await loadSkin(key, [`minecraft:entity/player/wide/${name}`, name === 'alex' ? 'minecraft:entity/alex' : 'minecraft:entity/steve']);
      headKeys.push(key);
    }
    // 每张皮肤一批（脸、帽子层各一个矩形）；没有贴图的头像一起画纯色
    const groups = new Map<string, number[]>();
    headKeys.forEach((key, i) => {
      const batchKey = skinOf.get(key) ? key : 'plain';
      groups.set(batchKey, [...(groups.get(batchKey) ?? []), i]);
    });
    const headBatches = [...groups].map(([key, members]) => {
      const tex = key === 'plain' ? null : (skinOf.get(key) ?? null);
      const quads = gui.quads(members.length * (tex ? 2 : 1), tex, 1);
      if (tex) {
        members.forEach((_, j) => {
          quads.region(2 * j, FACE, SKIN_SIZE);
          quads.region(2 * j + 1, HAT, SKIN_SIZE);
        });
      }
      return { quads, textured: tex !== null, members };
    });
    const headSlot = new Map<number, { quads: Quads; at: number; textured: boolean }>();
    for (const b of headBatches) b.members.forEach((p, j) => headSlot.set(p, { quads: b.quads, at: j, textured: b.textured }));

    // 信号格：1.20.2 起 gui/sprites/icon/ping_1–5、ping_unknown → 1.20.1 的 gui/icons（第 l 档在 [0, 176 + 8l]，l = 0 是满格，5 是未知）→ 纯色
    const levels = players.map((p) => pingLevel(p.ping));
    const pingBatches = new Map<number, { batch: PieceBatch; members: number[] }>();
    for (const level of new Set(levels)) {
      const row = level === 0 ? 5 : 5 - level;
      const piece = await loadPiece(ctx, {
        sprite: level === 0 ? 'minecraft:gui/sprites/icon/ping_unknown' : `minecraft:gui/sprites/icon/ping_${level}`,
        atlas: { id: 'minecraft:gui/icons', region: [0, 176 + 8 * row, PING_W, PING_H] },
        plain: level === 0 ? '#555555' : level >= 4 ? '#55FF55' : level >= 2 ? '#FFFF55' : '#FF5555',
      });
      const members = levels.flatMap((l, i) => (l === level ? [i] : []));
      pingBatches.set(level, { batch: pieceBatch(gui, piece, members.length, 1), members });
    }
    const pingSlot = new Map<number, { batch: PieceBatch; at: number }>();
    for (const b of pingBatches.values()) b.members.forEach((p, j) => pingSlot.set(p, { batch: b.batch, at: j }));

    // 加入的声音（游戏里没有，默认空），最多 12 个
    if (times && typeof params.sound === 'string') for (const at of sampleCues(times)) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.6) });

    const placeText = (text: RichText, gx: number, gy: number) => text.object.position.set(gx * G, -(gy + text.height / G / 2) * G, 2);
    const slideDir = anchor.startsWith('bottom') ? 1 : -1;

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 进入：整块从上面滑下来、淡入，各行从上往下依次出现；退出：往回滑、淡出（游戏里按住 Tab 直接出现、松开直接消失）
        const pIn = progress(t, win.in);
        const a = pIn * (1 - progress(t, win.out));
        const slide = 1 - eased(t, win.in, ctx.ease.cubicOut) + eased(t, win.out, ctx.ease.cubicIn);
        gui.root.visible = a > 0;
        const n = presentAt(t, total, times);
        const L = layouts[n]!;
        const order = orders[n]!;
        const rest = anchorTopLeft({ width: guiW, height: guiH }, anchor, L.box.w, L.box.h, anchor === 'center' ? 0 : margin);
        const ox = Math.round(rest.x - L.box.x);
        const oy = Math.round(rest.y - L.box.y);
        gui.root.position.set(-stage.width / 2 + ox * unit, stage.height / 2 - (oy + slideDir * SLIDE * slide) * unit, 0);

        // 三块底
        const rect = (i: number, r: readonly number[] | null) => (r ? bg.rect(i, r[0]!, r[1]!, r[2]!, r[3]!) : bg.hide(i));
        rect(0, L.headerBg);
        rect(1, n > 0 ? L.listBg : null);
        rect(2, L.footerBg);
        bg.commit();
        bg.setOpacity(a);
        header.forEach((text, i) => {
          if (!text) return;
          placeText(text, centeredX(headerW[i]!), L.headerY[i]!);
          text.setOpacity(a);
        });
        footer.forEach((text, i) => {
          if (!text) return;
          placeText(text, centeredX(footerW[i]!), L.footerY[i]!);
          text.setOpacity(a);
        });

        // 各行
        const rowsPerCol = Math.max(1, L.rows);
        const shown = new Set(order);
        for (let p = 0; p < total; p++) {
          const head = headSlot.get(p)!;
          const ping = pingSlot.get(p)!;
          if (!shown.has(p)) {
            rows.hide(p);
            if (head.textured) {
              head.quads.hide(2 * head.at);
              head.quads.hide(2 * head.at + 1);
            } else head.quads.hide(head.at);
            ping.batch.hide(ping.at);
            names[p]!.object.visible = false;
          }
        }
        order.forEach((p, i) => {
          const [x, y] = L.slots[i]!;
          const r = i % rowsPerCol;
          const joinedAt = times && p > 0 ? times[p - 1]! : null;
          const ra = rowReveal(pIn, r, rowsPerCol) * (joinedAt === null ? 1 : Math.min(1, Math.max(0, (t - joinedAt) / JOIN_FADE)));
          rows.rect(p, x, y, L.colW, ROW_FILL_H);
          rows.color(p, ROW_FILL.color, ROW_FILL.alpha * ra);
          const head = headSlot.get(p)!;
          if (head.textured) {
            for (const j of [2 * head.at, 2 * head.at + 1]) {
              head.quads.rect(j, x, y, HEAD, HEAD);
              head.quads.color(j, '#FFFFFF', ra);
            }
          } else {
            head.quads.rect(head.at, x, y, HEAD, HEAD);
            head.quads.color(head.at, HEAD_PLAIN[defaultSkinIndex(plainNames[p]!)]!, ra);
          }
          const ping = pingSlot.get(p)!;
          ping.batch.draw(ping.at, x + L.colW - PING_FROM_RIGHT, y, PING_W, PING_H);
          ping.batch.tint(ping.at, '#FFFFFF', ra);
          const name = names[p]!;
          name.object.visible = ra > 0;
          placeText(name, x + HEAD_ADVANCE, y);
          name.setOpacity(a * ra);
        });
        rows.commit();
        rows.setOpacity(a);
        for (const b of headBatches) {
          b.quads.commit();
          b.quads.setOpacity(a);
        }
        for (const b of pingBatches.values()) {
          b.batch.commit();
          b.batch.setOpacity(a);
        }
      },
      dispose() {
        bg.dispose();
        rows.dispose();
        for (const b of headBatches) b.quads.dispose();
        for (const b of pingBatches.values()) b.batch.dispose();
      },
    };
  },
};

export default template;
