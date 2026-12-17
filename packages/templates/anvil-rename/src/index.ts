// 048 铁砧改名 allay.builtin.anvil-rename（docs/templates/anvil-rename.md）。叠加层：铁砧界面，物品放进去，
// 输入框里删掉原来的名字、一个字一个字打出新名字，产物格出现改了名的物品和“附魔花费”，最后产物被拿走。
// 只用公开的模板接口；版式和打字节拍在 layout.ts（界面像素、秒）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { fadeInOut } from '../../_lib/src/fade';
import type { Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { containerPanel, inventorySlots, ITEM, slotItem } from '../../_lib/src/ui-container';
import { loadPiece, pieceBatch } from '../../_lib/src/ui-piece';
import {
  charsOf,
  COST_BACK_ALPHA,
  COST_COLOR,
  COST_Y,
  costBack,
  costX,
  cursorOn,
  ERROR,
  ERROR_ATLAS,
  ERROR_SPRITE,
  EXPENSIVE_COLOR,
  FIELD,
  FIELD_ATLAS,
  FIELD_DISABLED_ATLAS,
  FIELD_DISABLED_SPRITE,
  FIELD_SPRITE,
  formatCost,
  INPUT1,
  INPUT2,
  INVENTORY_LABEL_X,
  INVENTORY_LABEL_Y,
  LABEL_COLOR,
  OUTPUT,
  PANEL_TEXTURE,
  panelOffset,
  placePanel,
  plan,
  popScale,
  stateIndex,
  TEXT_X,
  TEXT_Y,
  TITLE_X,
  TITLE_Y,
  visibleStart,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.25), num(params.hold, 4), num(params.outDuration, 0.2));
    const anchor: Anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const place = placePanel(stage, Math.max(1, num(params.guiScale, 5)), anchor, num(params.margin, 10));
    const G = place.unit;
    const gui = createGui(ctx, G);
    const originX = -stage.width / 2 + place.x * G;
    const originY = stage.height / 2 - place.y * G;

    // 前后：面板 0，输入框、红叉、花费的底 0.5，文字 1，物品 10 个界面像素（方块物品有厚度）
    const Z_ITEM = 10 * G;

    const panel = await containerPanel(ctx, gui, { texture: PANEL_TEXTURE, slots: [INPUT1, INPUT2, OUTPUT, ...inventorySlots()] }, 0, 0, 0);
    const fades: { setOpacity(a: number): void }[] = [];
    fades.push(panel);
    const disposables: { dispose(): void }[] = [];
    disposables.push(panel);

    // 输入框（有物品时可用）和红叉：1.20.2 起的单张精灵 → 1.20.1 面板图集里的那一块 → 纯色
    const field = pieceBatch(gui, await loadPiece(ctx, { sprite: FIELD_SPRITE, atlas: { id: PANEL_TEXTURE, region: FIELD_ATLAS }, plain: '#000000' }), 1, 0.5);
    const fieldOff = pieceBatch(gui, await loadPiece(ctx, { sprite: FIELD_DISABLED_SPRITE, atlas: { id: PANEL_TEXTURE, region: FIELD_DISABLED_ATLAS }, plain: '#6B6B6B' }), 1, 0.5);
    const error = pieceBatch(gui, await loadPiece(ctx, { sprite: ERROR_SPRITE, atlas: { id: PANEL_TEXTURE, region: ERROR_ATLAS }, plain: '#C02020' }), 1, 0.5);
    for (const b of [field, fieldOff, error]) {
      fades.push(b);
      disposables.push(b);
    }

    // 容器标签：深灰、不带阴影
    const labelFont = fontOf(params.labelFont);
    const labels = [
      { text: str(params.title, ''), x: TITLE_X, y: TITLE_Y },
      { text: str(params.inventoryLabel, ''), x: INVENTORY_LABEL_X, y: INVENTORY_LABEL_Y },
    ];
    for (const l of labels) {
      if (l.text.trim() === '') continue;
      const t = ctx.text.create({ text: l.text, size: G, color: LABEL_COLOR, align: 'left', font: { ...labelFont, shadow: labelFont.shadow ?? false } });
      gui.putText(t, l.x, l.y, 1);
      fades.push(t);
    }

    // 打字的安排
    const original = charsOf(str(params.originalName, ''));
    const name = charsOf(str(params.name, ''));
    const tooExpensive = bool(params.tooExpensive, false);
    const useSecond = bool(params.useSecond, false);
    const take = bool(params.takeResult, true) && !tooExpensive;
    const p = plan(win.in.end, win.out.start, original, name, num(params.typeSpeed, 10), { second: useSecond, take });
    const originalText = original.join('');

    // 输入框里的字：白字带阴影。每个状态显示的那一段先建好（update 里只切换可见）；字的前进宽度用“字 + x”减“x”量出来
    const nameFont = fontOf(params.nameFont);
    const nameStyle = { ...nameFont, shadow: nameFont.shadow ?? true };
    const probe = (text: string) => ctx.text.create({ text, size: G, align: 'left', font: nameStyle }).width / G;
    const xWidth = probe('x');
    const advances = new Map<string, number>();
    const advanceOf = (ch: string) => {
      let w = advances.get(ch);
      if (w === undefined) {
        w = Math.max(0, probe(`${ch}x`) - xWidth);
        advances.set(ch, w);
      }
      return w;
    };
    const texts = new Map<string, TextObject>();
    const shown = p.states.map((s) => {
      const chars = [...s.text];
      const adv = chars.map(advanceOf);
      const start = visibleStart(adv);
      const visible = chars.slice(start).join('');
      if (visible !== '' && !texts.has(visible)) {
        const t = ctx.text.create({ text: visible, size: G, color: '#FFFFFF', align: 'left', font: nameStyle });
        gui.putText(t, TEXT_X, TEXT_Y, 1);
        t.object.visible = false;
        texts.set(visible, t);
        fades.push(t);
      }
      return { visible, at: s.at, cursorX: TEXT_X + adv.slice(start).reduce((a, b) => a + b, 0) };
    });
    const cursor = ctx.text.create({ text: '_', size: G, color: '#FFFFFF', align: 'left', font: nameStyle });
    gui.putText(cursor, TEXT_X, TEXT_Y, 1);
    fades.push(cursor);

    // 花费：绿字（过于昂贵时红字），带阴影，右对齐，背后一块半透明的黑底
    const costFont = fontOf(params.costFont);
    const costStyle = { ...costFont, shadow: costFont.shadow ?? true };
    const costLine = tooExpensive ? str(params.expensiveLabel, '') : formatCost(str(params.costLabel, ''), Math.round(num(params.cost, 1)));
    const costText = costLine.trim() === '' ? null : ctx.text.create({ text: costLine, size: G, color: tooExpensive ? EXPENSIVE_COLOR : COST_COLOR, align: 'left', font: costStyle });
    const costQuad = gui.quads(1, null, 0.5);
    if (costText) {
      const w = Math.round(costText.width / G);
      gui.putText(costText, costX(w), COST_Y, 1);
      const [bx, by, bw, bh] = costBack(w);
      costQuad.rect(0, bx, by, bw, bh);
      costQuad.color(0, '#000000', COST_BACK_ALPHA);
    } else costQuad.hide(0);
    costQuad.commit();
    fades.push(costQuad);
    disposables.push(costQuad);

    // 物品：两个输入、产物（和第一个输入同一种物品）
    const itemId = str(params.item, '');
    const first = await slotItem(ctx, gui, itemId, INPUT1[0], INPUT1[1], Z_ITEM);
    const second = useSecond ? await slotItem(ctx, gui, str(params.secondItem, ''), INPUT2[0], INPUT2[1], Z_ITEM) : null;
    const output = tooExpensive ? null : await slotItem(ctx, gui, itemId, OUTPUT[0], OUTPUT[1], Z_ITEM);
    // 产物出现：输入框里的名字和原来的不一样（或者放了第二个物品）的第一刻
    const changedAt = p.states.find((s) => s.text !== originalText)?.at ?? Infinity;
    const resultAt = tooExpensive ? Infinity : Math.min(changedAt, useSecond && p.secondAt !== null ? p.secondAt : Infinity);
    const lastPlace = p.secondAt ?? p.placeAt;

    // 音效：打字（默认没有，游戏里打字没声音）每个字一下，最多 12 个；拿走产物时铁砧的声音
    if (typeof params.typeSound === 'string') {
      for (const at of sampleCues(p.states.filter((s) => s.typed).map((s) => s.at))) ctx.audio.cue(params.typeSound, at, { gain: num(params.typeVolume, 0.5) });
    }
    if (p.takeAt !== null && typeof params.takeSound === 'string') ctx.audio.cue(params.takeSound, p.takeAt, { gain: num(params.volume, 0.6) });

    const ease = ctx.ease.cubicOut;
    const setItem = (obj: Object3D | null, s: number) => {
      if (!obj) return;
      obj.visible = s > 0;
      obj.scale.setScalar(ITEM * G * Math.max(1e-4, s));
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        gui.root.visible = a > 0;
        // 整体：从上面落下来、落地弹两下并淡入；退出时往上提并淡出
        gui.root.position.set(originX, originY - panelOffset(progress(t, win.in), progress(t, win.out)) * G, 0);
        for (const f of fades) f.setOpacity(a);
        const k = ease(a);

        const taken = p.takeAt !== null && t >= p.takeAt;
        const hasFirst = t >= p.placeAt && !taken;
        const hasSecond = p.secondAt !== null && t >= p.secondAt && !taken;
        setItem(first, hasFirst ? k * popScale(t, p.placeAt) : 0);
        setItem(second, hasSecond && p.secondAt !== null ? k * popScale(t, p.secondAt) : 0);
        const resultOn = t >= resultAt && !taken;
        const gone = p.takeAt === null || t < p.takeAt ? 1 : Math.max(0, 1 - (t - p.takeAt) / 0.12);
        setItem(output, t >= resultAt ? k * popScale(t, resultAt) * gone : 0);

        // 输入框：有物品时可用，显示当前的字和闪烁的光标；拿走后变回不可用、清空
        if (hasFirst) {
          field.draw(0, FIELD.x, FIELD.y, FIELD.w, FIELD.h);
          fieldOff.hide(0);
        } else {
          fieldOff.draw(0, FIELD.x, FIELD.y, FIELD.w, FIELD.h);
          field.hide(0);
        }
        field.commit();
        fieldOff.commit();
        const i = hasFirst ? stateIndex(p.states, t) : -1;
        const now = i >= 0 ? (shown[i] ?? null) : null;
        for (const [text, obj] of texts) obj.object.visible = now !== null && text === now.visible;
        cursor.object.visible = now !== null && cursorOn(t, now.at);
        if (now) cursor.object.position.x = now.cursorX * G;

        // 花费（有产物时）或“过于昂贵！”（东西都放进去以后）；有输入而没有产物时箭头上是红叉
        const costOn = tooExpensive ? hasFirst && t >= lastPlace : resultOn;
        if (costText) costText.object.visible = costOn;
        costQuad.object.visible = costOn && costText !== null;
        if (hasFirst && !resultOn) error.draw(0, ERROR.x, ERROR.y, ERROR.w, ERROR.h);
        else error.hide(0);
        error.commit();
      },
      dispose() {
        for (const d of disposables) d.dispose();
      },
    };
  },
};

export default template;
