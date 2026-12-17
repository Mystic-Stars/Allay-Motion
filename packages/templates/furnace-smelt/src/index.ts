// 047 熔炼 allay.builtin.furnace-smelt（docs/templates/furnace-smelt.md）。叠加层：熔炉（高炉、烟熏炉）界面，
// 燃料点着、火焰慢慢变矮，箭头从左走到右，产物一个个出来。只用公开的模板接口；版式和熔炼过程在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import type { Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { containerPanel, inventorySlots, itemCount, ITEM, slotItem } from '../../_lib/src/ui-container';
import { loadPiece, pieceBatch } from '../../_lib/src/ui-piece';
import {
  ARROW,
  ARROW_ATLAS,
  arrowWidth,
  burnSprite,
  FLAME,
  FLAME_ATLAS,
  flameRows,
  FUEL,
  fuelItems,
  fuelRemainder,
  furnaceState,
  INPUT,
  INVENTORY_LABEL_X,
  INVENTORY_LABEL_Y,
  type Kind,
  KINDS,
  LABEL_COLOR,
  litSprite,
  OUTPUT,
  OUTPUT_BIG,
  panelDrop,
  panelTexture,
  placePanel,
  planProcess,
  popScale,
  RECIPE_BUTTON,
  RECIPE_BUTTON_ATLAS,
  RECIPE_BUTTON_SPRITE,
  takeTime,
  TITLE_Y,
  titleX,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const TITLE_PARAM: Readonly<Record<Kind, string>> = { furnace: 'furnaceTitle', blastFurnace: 'blastFurnaceTitle', smoker: 'smokerTitle' };

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.2), num(params.hold, 4.5), num(params.outDuration, 0.2));
    const anchor: Anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const kind: Kind = KINDS.find((k) => k === params.kind) ?? 'furnace';
    const place = placePanel(stage, Math.max(1, num(params.guiScale, 5)), anchor, num(params.margin, 10));
    const G = place.unit;
    const gui = createGui(ctx, G);
    const originX = -stage.width / 2 + place.x * G;
    const originY = stage.height / 2 - place.y * G;

    // 前后：面板 0，火焰、箭头 0.5，标签 1，物品 10 个界面像素（方块物品有厚度），数量在物品前面
    const Z_ITEM = 10 * G;
    const Z_COUNT = 21 * G;

    const panel = await containerPanel(ctx, gui, { texture: panelTexture(kind), slots: [INPUT, FUEL, ...inventorySlots()], bigSlots: [OUTPUT_BIG] }, 0, 0, 0);
    const fades: { setOpacity(a: number): void }[] = [];
    fades.push(panel);
    const disposables: { dispose(): void }[] = [];
    disposables.push(panel);

    if (bool(params.recipeBook, true)) {
      const piece = await loadPiece(ctx, { sprite: RECIPE_BUTTON_SPRITE, atlas: { id: RECIPE_BUTTON_ATLAS, region: [0, 0, RECIPE_BUTTON.w, RECIPE_BUTTON.h] }, plain: '#8B8B8B' });
      const button = pieceBatch(gui, piece, 1, 0.5);
      button.draw(0, RECIPE_BUTTON.x, RECIPE_BUTTON.y, RECIPE_BUTTON.w, RECIPE_BUTTON.h);
      button.commit();
      fades.push(button);
      disposables.push(button);
    }

    // 火焰和箭头：1.20.2 起的单张精灵 → 1.20.1 面板图集右边的那一块 → 纯色
    const flame = pieceBatch(gui, await loadPiece(ctx, { sprite: litSprite(kind), atlas: { id: panelTexture(kind), region: FLAME_ATLAS }, plain: '#FF9A1F' }), 1, 0.5);
    const arrow = pieceBatch(gui, await loadPiece(ctx, { sprite: burnSprite(kind), atlas: { id: panelTexture(kind), region: ARROW_ATLAS }, plain: '#FFFFFF' }), 1, 0.5);
    fades.push(flame, arrow);
    disposables.push(flame, arrow);

    // 容器标签：深灰、不带阴影；标题水平居中
    const labelFont = fontOf(params.labelFont);
    const label = (text: string, x: (w: number) => number, y: number): TextObject | null => {
      if (text.trim() === '') return null;
      const t = ctx.text.create({ text, size: G, color: LABEL_COLOR, align: 'left', font: { ...labelFont, shadow: labelFont.shadow ?? false } });
      gui.putText(t, x(t.width / G), y, 1);
      fades.push(t);
      return t;
    };
    label(str(params[TITLE_PARAM[kind]], ''), titleX, TITLE_Y);
    label(str(params.inventoryLabel, ''), () => INVENTORY_LABEL_X, INVENTORY_LABEL_Y);

    // 熔炼的安排
    const inputCount = Math.max(1, Math.round(num(params.inputCount, 8)));
    const fuelCount = Math.max(1, Math.round(num(params.fuelCount, 4)));
    const fuelId = str(params.fuel, 'minecraft:coal');
    const proc = planProcess(win.in.end, win.out.start, num(params.cookTime, 1.2), num(params.loops, 3), inputCount, fuelCount, fuelItems(fuelId));
    const doneAt = (k: number) => proc.start + k * proc.cook;
    const take = bool(params.takeOutput, false) && proc.loops > 0;
    const takeAt = take ? takeTime(win.out.start, win.out.start - win.in.end, doneAt(proc.loops)) : null;

    // 物品和各个数量（数量会变：每个可能出现的值先建好一份文字，update 里只切换可见）
    const countFont = fontOf(params.countFont);
    const countStyle = { ...countFont, shadow: countFont.shadow ?? true };
    const counts = (values: readonly number[], pos: readonly [number, number]) => {
      const map = new Map<number, TextObject>();
      for (const v of values) {
        if (map.has(v)) continue;
        const text = itemCount(ctx, gui, v, pos[0], pos[1], countStyle, Z_COUNT);
        if (text) {
          map.set(v, text);
          fades.push(text);
        }
      }
      return map;
    };
    const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
    const input = await slotItem(ctx, gui, str(params.input, ''), INPUT[0], INPUT[1], Z_ITEM);
    const inputCounts = counts(range(inputCount - proc.loops, inputCount), INPUT);
    const fuel = await slotItem(ctx, gui, fuelId, FUEL[0], FUEL[1], Z_ITEM);
    const fuelCounts = counts(range(fuelCount - proc.fuelsUsed, fuelCount), FUEL);
    const restId = fuelRemainder(fuelId);
    const fuelRest = restId && fuelCount - proc.fuelsUsed <= 0 ? await slotItem(ctx, gui, restId, FUEL[0], FUEL[1], Z_ITEM) : null;
    const output = await slotItem(ctx, gui, str(params.output, ''), OUTPUT[0], OUTPUT[1], Z_ITEM);
    const outputCounts = counts(range(1, proc.loops), OUTPUT);

    // 音效：点火时一下（游戏里着火的炉子隔一阵随机响一下，这里只放一次）；拿走产物时一下（游戏里拿产物会掉经验球）
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, proc.start, { gain: num(params.volume, 0.6) });
    if (takeAt !== null && typeof params.takeSound === 'string') ctx.audio.cue(params.takeSound, takeAt, { gain: num(params.takeVolume, 0.6) });

    const ease = ctx.ease.cubicOut;
    const setItem = (obj: Object3D | null, s: number) => {
      if (!obj) return;
      obj.visible = s > 0;
      obj.scale.setScalar(ITEM * G * Math.max(1e-4, s));
    };
    const showCount = (map: Map<number, TextObject>, value: number) => {
      for (const [v, text] of map) text.object.visible = v === value;
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        gui.root.visible = a > 0;
        // 整体：从下面升上来并淡入，退出时沉下去并淡出
        gui.root.position.set(originX, originY - panelDrop(progress(t, win.in), progress(t, win.out)) * G, 0);
        for (const f of fades) f.setOpacity(a);
        const k = ease(a);

        const s = furnaceState(t, proc);
        const taken = takeAt !== null && t >= takeAt;
        const inputLeft = inputCount - s.done;
        const fuelLeft = fuelCount - s.fuelsTaken;
        setItem(input, inputLeft > 0 ? k : 0);
        showCount(inputCounts, inputLeft);
        setItem(fuel, fuelLeft > 0 ? k * popScale(t, proc.start) : 0);
        setItem(fuelRest, fuelLeft > 0 ? 0 : k);
        showCount(fuelCounts, fuelLeft);
        // 产物：熔好一个的那一刻小弹一下；拿走后 0.12 秒缩没
        const pop = s.done > 0 ? popScale(t, doneAt(s.done)) : 0;
        const gone = takeAt === null || t < takeAt ? 1 : Math.max(0, 1 - (t - takeAt) / 0.12);
        setItem(output, s.done > 0 ? k * pop * gone : 0);
        showCount(outputCounts, taken ? 0 : s.done);

        // 火焰露出下面 rows 行；箭头露出左边 w 列
        if (s.lit) {
          const rows = flameRows(s.litProgress);
          flame.draw(0, FLAME.x, FLAME.y + FLAME.h - rows, FLAME.w, rows, [0, 1 - rows / FLAME.h, 1, 1]);
        } else flame.hide(0);
        const w = arrowWidth(s.cookProgress);
        if (w > 0) arrow.draw(0, ARROW.x, ARROW.y, w, ARROW.h, [0, 0, w / ARROW.w, 1]);
        else arrow.hide(0);
        flame.commit();
        arrow.commit();
      },
      dispose() {
        for (const d of disposables) d.dispose();
      },
    };
  },
};

export default template;
