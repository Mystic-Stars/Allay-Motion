// 046 合成 allay.builtin.crafting-recipe（docs/templates/crafting-recipe.md）。叠加层：工作台界面，材料一个个放进九宫格，
// 结果格里出现成品，成品被拿走。只用公开的模板接口；版式和节拍在 layout.ts（界面像素、秒）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import type { Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { sampleCues } from '../../_lib/src/cues';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { containerPanel, CONTAINER_H, CONTAINER_W, inventorySlots, itemCount, ITEM, slotHighlight, slotItem } from '../../_lib/src/ui-container';
import { loadPiece, pieceBatch } from '../../_lib/src/ui-piece';
import {
  beats,
  craftingRemainder,
  gridSlot,
  INVENTORY_LABEL_X,
  INVENTORY_LABEL_Y,
  type Key,
  LABEL_COLOR,
  landScale,
  PANEL_TEXTURE,
  panelScale,
  parsePattern,
  placePanel,
  placementOrder,
  RECIPE_BUTTON,
  RECIPE_BUTTON_ATLAS,
  RECIPE_BUTTON_SPRITE,
  RESULT_BIG,
  RESULT_X,
  RESULT_Y,
  takeScale,
  TITLE_X,
  TITLE_Y,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.2), num(params.hold, 3.5), num(params.outDuration, 0.2));
    const anchor: Anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const place = placePanel(stage, Math.max(1, num(params.guiScale, 5)), anchor, num(params.margin, 10));
    const G = place.unit;
    const gui = createGui(ctx, G);
    // 界面坐标以面板左上角为原点；面板左上角在舞台上的位置
    const originX = -stage.width / 2 + place.x * G;
    const originY = stage.height / 2 - place.y * G;

    // 前后：面板 0，格子高亮的底 0.5，标签 1，物品 10 个界面像素（方块是有厚度的斜视角小方块），高亮的面和数量在物品前面
    const Z_ITEM = 10 * G;
    const Z_FRONT = 20 * G;
    const Z_COUNT = 21 * G;

    const panel = await containerPanel(ctx, gui, { texture: PANEL_TEXTURE, slots: [...Array.from({ length: 9 }, (_, i) => gridSlot(i)), ...inventorySlots()], bigSlots: [RESULT_BIG] }, 0, 0, 0);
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

    // 容器标签：深灰、不带阴影
    const labelFont = fontOf(params.labelFont);
    const label = (text: string, x: number, y: number): TextObject | null => {
      if (text.trim() === '') return null;
      const t = ctx.text.create({ text, size: G, color: LABEL_COLOR, align: 'left', font: { ...labelFont, shadow: labelFont.shadow ?? false } });
      gui.putText(t, x, y, 1);
      return t;
    };
    const title = label(str(params.title, ''), TITLE_X, TITLE_Y);
    const inventoryLabel = label(str(params.inventoryLabel, ''), INVENTORY_LABEL_X, INVENTORY_LABEL_Y);
    for (const t of [title, inventoryLabel]) if (t) fades.push(t);

    const highlight = await slotHighlight(ctx, gui, 0.5, Z_FRONT);
    fades.push(highlight);
    disposables.push(highlight);

    // 九宫格：按配方放材料，按先后排好
    const grid = parsePattern(str(params.pattern, ''));
    const keyIds: Record<Key, string> = { A: str(params.keyA, ''), B: str(params.keyB, ''), C: str(params.keyC, ''), D: str(params.keyD, '') };
    const order = placementOrder(grid, params.placeOrder === 'bySlot' ? 'bySlot' : 'byMaterial');
    const take = bool(params.takeResult, true);
    const beat = beats(win.in.end, win.out.start, order.length, num(params.placeInterval, 0.15), take);
    const materials: { obj: Object3D | null; remainder: Object3D | null; at: number; slot: [number, number] }[] = [];
    for (const [j, i] of order.entries()) {
      const id = keyIds[grid[i]!];
      const [x, y] = gridSlot(i);
      const obj = await slotItem(ctx, gui, id, x, y, Z_ITEM);
      const rest = craftingRemainder(id);
      const remainder = take && rest ? await slotItem(ctx, gui, rest, x, y, Z_ITEM) : null;
      materials.push({ obj, remainder, at: beat.place[j]!, slot: [x, y] });
    }

    // 成品和数量（白字带阴影）
    const result = await slotItem(ctx, gui, str(params.result, ''), RESULT_X, RESULT_Y, Z_ITEM);
    const countFont = fontOf(params.countFont);
    const count = itemCount(ctx, gui, Math.round(num(params.count, 1)), RESULT_X, RESULT_Y, { ...countFont, shadow: countFont.shadow ?? true }, Z_COUNT);
    if (count) fades.push(count);

    // 音效：每次放材料一下（最多 12 个），拿走成品一下；界面音不带位置
    if (typeof params.placeSound === 'string') for (const at of sampleCues(beat.place)) ctx.audio.cue(params.placeSound, at, { gain: num(params.placeVolume, 0.4) });
    if (beat.takeAt !== null && typeof params.takeSound === 'string') ctx.audio.cue(params.takeSound, beat.takeAt, { gain: num(params.volume, 0.8) });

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
        // 整体：从略小放大并淡入，退出时缩小并淡出；缩放以面板中心为准
        const s = panelScale(progress(t, win.in), progress(t, win.out));
        gui.root.scale.setScalar(s);
        gui.root.position.set(originX + ((1 - s) * CONTAINER_W * G) / 2, originY - ((1 - s) * CONTAINER_H * G) / 2, 0);
        for (const f of fades) f.setOpacity(a);
        // 物品的材质是引擎的，不改它的不透明度：淡入淡出时跟着缩放
        const k = ease(a);

        const taken = beat.takeAt !== null && t >= beat.takeAt;
        let hovered: readonly number[] | null = null;
        for (const m of materials) {
          setItem(m.obj, taken ? 0 : landScale(t, m.at) * k);
          setItem(m.remainder, taken ? k : 0);
          if (t >= m.at) hovered = m.slot;
        }
        const resultScale = t >= beat.resultAt ? landScale(t, beat.resultAt) * takeScale(t, beat.takeAt) : 0;
        setItem(result, resultScale * k);
        if (count) count.object.visible = t >= beat.resultAt && !taken;
        if (beat.hoverResultAt !== null && t >= beat.hoverResultAt) hovered = [RESULT_X, RESULT_Y];
        highlight.at(hovered);
      },
      dispose() {
        for (const d of disposables) d.dispose();
      },
    };
  },
};

export default template;
