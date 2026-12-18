// _lib 里第 2 批加的界面元素（packages/templates/_lib/src/ui-*.ts）的单元测试：纯函数，以及按“新精灵 → 旧图集 → 纯色”
// 取贴图的先后。要 THREE 的部分用真实的 three（不碰 WebGL）和一个假的 ctx；画面本身由各模板的引擎测试覆盖。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SetupContext, TextOptions } from '../../packages/template-sdk/src/index';
import { createGui } from '../../packages/templates/_lib/src/gui-kit';
import { atlasHalves, BUTTON_ATLAS, BUTTON_ATLAS_Y, BUTTON_H, BUTTON_SPRITES, createButton, labelTop, loadButtonSkin } from '../../packages/templates/_lib/src/ui-button';
import { CONTAINER_H, CONTAINER_W, containerPanel, COUNT_RIGHT, COUNT_TOP, inventorySlots, itemCount, SLOT_HIGHLIGHT_BACK, SLOT_HIGHLIGHT_FRONT, slotHighlight, slotItem } from '../../packages/templates/_lib/src/ui-container';
import { loadPanoramaFaces, PANORAMA_FACES } from '../../packages/templates/_lib/src/ui-panorama';
import { loadPiece, pieceBatch } from '../../packages/templates/_lib/src/ui-piece';
import { argb, gradientRect, linearDarkenAlpha, tiledRect } from '../../packages/templates/_lib/src/ui-screen';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Mesh = InstanceType<SetupContext['THREE']['Mesh']>;
type BufferAttribute = InstanceType<SetupContext['THREE']['BufferAttribute']>;

/** 假 ctx：have 里列出的贴图、物品才有；文字每个字 6 宽、高 8 个字体像素（同引擎的一行原版字） */
function fakeCtx(have: readonly string[] = []) {
  const scene = new THREE.Scene();
  const requested: { id: string; optional: boolean }[] = [];
  const texts: { opts: TextOptions; object: InstanceType<SetupContext['THREE']['Object3D']>; width: number; height: number; setOpacity(a: number): void }[] = [];
  const sprites: { object: InstanceType<SetupContext['THREE']['Object3D']>; size: [number, number] }[] = [];
  const ctx = {
    THREE,
    scene,
    resources: {
      texture: async (id: string, opts?: { optional?: boolean }) => {
        requested.push({ id, optional: opts?.optional === true });
        return have.includes(id) ? new THREE.Texture() : null;
      },
      item: async (id: string, opts?: { optional?: boolean }) => {
        requested.push({ id, optional: opts?.optional === true });
        return have.includes(id) ? { kind: 'item', single: (o?: { view?: string }) => Object.assign(new THREE.Group(), { userData: { view: o?.view } }) } : null;
      },
    },
    text: {
      create: (opts: TextOptions) => {
        const t = { opts, object: new THREE.Object3D(), width: [...opts.text].length * 6 * opts.size, height: 8 * opts.size, setOpacity: () => {} };
        texts.push(t);
        return t;
      },
    },
    sprite: {
      create: () => {
        const s = { object: new THREE.Object3D(), size: [0, 0] as [number, number], setSize: (w: number, h: number) => void (s.size = [w, h]), setOpacity: () => {} };
        sprites.push(s);
        return s;
      },
    },
  };
  return { ctx: ctx as unknown as SetupContext, scene, requested, texts, sprites };
}

const positions = (mesh: Mesh) => (mesh.geometry.getAttribute('position') as BufferAttribute).array as Float32Array;

describe('T-TPL-LIB-U1 元素的贴图来源：新精灵 → 旧图集 → 纯色，都用可选贴图', () => {
  const def = { sprite: 'minecraft:gui/sprites/a', atlas: { id: 'minecraft:gui/old', region: [176, 14, 24, 16] }, plain: '#123456' };
  it('有新精灵时用它，整张贴图', async () => {
    const f = fakeCtx(['minecraft:gui/sprites/a', 'minecraft:gui/old']);
    const p = await loadPiece(f.ctx, def);
    expect(p.kind).toBe('sprite');
    expect(p.uv).toEqual([0, 0, 1, 1]);
    expect(f.requested).toEqual([{ id: 'minecraft:gui/sprites/a', optional: true }]);
  });
  it('只有旧图集时取那一块（按 256 换算）', async () => {
    const f = fakeCtx(['minecraft:gui/old']);
    const p = await loadPiece(f.ctx, def);
    expect(p.kind).toBe('atlas');
    expect(p.uv).toEqual([176 / 256, 14 / 256, 200 / 256, 30 / 256]);
    expect(f.requested.every((r) => r.optional)).toBe(true);
  });
  it('都没有时是纯色；批次里裁切只取左边一截', async () => {
    const f = fakeCtx();
    const p = await loadPiece(f.ctx, def);
    expect(p.kind).toBe('plain');
    const gui = createGui(f.ctx, 2);
    const batch = pieceBatch(gui, p, 2);
    batch.draw(0, 10, 20, 12, 16, [0, 0, 0.5, 1]);
    batch.commit();
    const pos = positions(batch.object as Mesh);
    // 左上角 (10, 20) → (20, −40)，宽 12 → 右边 x = 44
    expect([pos[0], pos[1], pos[6]]).toEqual([20, -40, 44]);
    // 宽或高为 0 时隐藏
    batch.draw(1, 0, 0, 0, 16);
    expect([...pos.slice(12, 24)].every((v) => v === 0)).toBe(true);
  });
});

describe('T-TPL-LIB-U2 按钮', () => {
  it('三种状态的精灵要齐，缺一张退回旧图集，再缺画纯色', async () => {
    const all = Object.values(BUTTON_SPRITES);
    expect((await loadButtonSkin(fakeCtx([...all, BUTTON_ATLAS]).ctx)).kind).toBe('sprite');
    expect((await loadButtonSkin(fakeCtx([all[0]!, all[1]!, BUTTON_ATLAS]).ctx)).kind).toBe('atlas');
    expect((await loadButtonSkin(fakeCtx([all[0]!]).ctx)).kind).toBe('plain');
  });
  it('旧图集：左半取最左边、右半取最右边，两块拼起来宽度不变，两头的边框都在', () => {
    for (const w of [200, 204, 98, 99, 150, 20]) {
      const [l, r] = atlasHalves(w, 'hover');
      expect(l!.dw + r!.dw).toBe(w);
      expect(l!.region[0]).toBe(0);
      expect(r!.region[0] + r!.region[2]).toBe(200);
      expect(l!.region[1]).toBe(BUTTON_ATLAS_Y.hover);
      expect(r!.dx).toBe(l!.dw);
    }
    expect(BUTTON_ATLAS_Y).toEqual({ disabled: 46, normal: 66, hover: 86 });
  });
  it('文字竖直居中：原版字体一行高 8，上边在按钮上边下方 6；缩小的文字按缩小后的高度居中', () => {
    expect(labelTop(100, 8)).toBe(106);
    expect(labelTop(100, 8, 0.5)).toBe(108);
    expect(BUTTON_H).toBe(20);
  });
  it('比按钮还宽的文字整体缩小到按钮宽减 4；可用和不可用两份文字只显示一份', async () => {
    const f = fakeCtx();
    const gui = createGui(f.ctx, 1);
    const skin = await loadButtonSkin(f.ctx);
    const b = createButton(f.ctx, gui, skin, { x: 0, y: 0, w: 50, label: 'abcdefghijklmnopqrst', font: { family: 'minecraft:default' } });
    expect(b.label!.object.scale.x).toBeCloseTo(46 / 120);
    const [normal, disabled] = f.texts;
    expect([normal!.object.visible, disabled!.object.visible]).toEqual([true, false]);
    b.setState('disabled');
    expect([normal!.object.visible, disabled!.object.visible]).toEqual([false, true]);
    expect(disabled!.opts.color).toBe('#A0A0A0');
  });
});

describe('T-TPL-LIB-U3 容器面板与格子', () => {
  it('面板 176 × 166；玩家物品栏三行九列从 (8, 84) 起，快捷栏在 y = 142', () => {
    expect([CONTAINER_W, CONTAINER_H]).toEqual([176, 166]);
    const s = inventorySlots();
    expect(s).toHaveLength(36);
    expect(s[0]).toEqual([8, 84]);
    expect(s[26]).toEqual([152, 120]);
    expect(s[27]).toEqual([8, 142]);
  });
  it('没有面板贴图时画纯色面板和格子（不记警告：用可选贴图）', async () => {
    const f = fakeCtx();
    const gui = createGui(f.ctx, 1);
    const panel = await containerPanel(f.ctx, gui, { texture: 'minecraft:gui/container/furnace', slots: [[56, 17]], bigSlots: [[111, 30, 26, 26]] }, 0, 0);
    expect(panel.kind).toBe('plain');
    expect(f.requested).toEqual([{ id: 'minecraft:gui/container/furnace', optional: true }]);
  });
  it('物品用可选句柄、格子里的画法；没有时返回 null', async () => {
    const f = fakeCtx(['minecraft:stick']);
    const gui = createGui(f.ctx, 2);
    const obj = await slotItem(f.ctx, gui, 'minecraft:stick', 30, 17);
    expect(obj?.userData.view).toBe('gui');
    expect(obj?.scale.x).toBe(32);
    // 中心在格子中间 (38, 25)
    expect([obj?.position.x, obj?.position.y]).toEqual([76, -50]);
    expect(await slotItem(f.ctx, gui, 'minecraft:diamond', 0, 0)).toBeNull();
    expect(await slotItem(f.ctx, gui, '  ', 0, 0)).toBeNull();
    expect(f.requested.every((r) => r.optional)).toBe(true);
  });
  it('数量：大于 1 才画，右边在物品左边 + 17、上边在 + 9，默认带阴影', () => {
    const f = fakeCtx();
    const gui = createGui(f.ctx, 1);
    expect(itemCount(f.ctx, gui, 1, 0, 0, { family: 'minecraft:default' })).toBeNull();
    const t = itemCount(f.ctx, gui, 64, 10, 20, { family: 'minecraft:default' })!;
    expect([COUNT_RIGHT, COUNT_TOP]).toEqual([17, 9]);
    expect(t.object.position.x).toBe(27);
    expect(f.texts[0]!.opts.align).toBe('right');
    expect(f.texts[0]!.opts.text).toBe('64');
    expect((f.texts[0]!.opts.font as { shadow?: boolean }).shadow).toBe(true);
  });
  it('悬停高亮：两张精灵齐了用精灵（比物品大一圈），否则 50% 的白块', async () => {
    const f = fakeCtx([SLOT_HIGHLIGHT_BACK, SLOT_HIGHLIGHT_FRONT]);
    const gui = createGui(f.ctx, 1);
    const h = await slotHighlight(f.ctx, gui, 0, 2);
    expect(h.kind).toBe('sprite');
    h.at([30, 17]);
    // 24 × 24 的中心在物品左上角 (−4, −4) + 12
    expect([f.sprites[0]!.object.position.x, f.sprites[0]!.object.position.y]).toEqual([38, -25]);
    expect(f.sprites[0]!.size).toEqual([24, 24]);
    expect((await slotHighlight(fakeCtx([SLOT_HIGHLIGHT_BACK]).ctx, gui, 0, 2)).kind).toBe('plain');
  });
});

describe('T-TPL-LIB-U4 整屏的底', () => {
  it('游戏的 ARGB 整数 → 颜色和不透明度', () => {
    expect(argb(0x60500000)).toEqual({ color: '#500000', alpha: 0x60 / 255 });
    expect(argb(0xa0803030)).toEqual({ color: '#803030', alpha: 0xa0 / 255 });
    expect(argb(-1072689136)).toEqual({ color: '#101010', alpha: 0xc0 / 255 });
  });
  it('压在自己的底上的黑色层：线性空间里的不透明度让 sRGB 上的结果是底色 × (1 − k)', () => {
    expect(linearDarkenAlpha(0)).toBe(0);
    expect(linearDarkenAlpha(1)).toBe(1);
    // 底色 sRGB 0.8，压 k = 0.5：线性里 lin(0.8) × (1 − α) 换回 sRGB 应是 0.4（近似 2.2 次幂）
    const k = 0.5;
    const out = Math.pow(Math.pow(0.8, 2.2) * (1 - linearDarkenAlpha(k)), 1 / 2.2);
    expect(out).toBeCloseTo(0.8 * (1 - k));
  });
  it('渐变：上边、下边各一种颜色', () => {
    const f = fakeCtx();
    const gui = createGui(f.ctx, 2);
    const g = gradientRect(f.ctx, gui, 0, 0, 10, 5, argb(0x60500000), argb(0xa0803030));
    const col = ((g.object as Mesh).geometry.getAttribute('color') as BufferAttribute).array;
    expect(col[3]).toBeCloseTo(0x60 / 255);
    expect(col[7]).toBeCloseTo(0xa0 / 255);
    expect(positions(g.object as Mesh)[4]).toBe(-10);
  });
  it('平铺：偏移按一块取模，滚动一整块和不滚一样', () => {
    const f = fakeCtx();
    const gui = createGui(f.ctx, 1);
    const tiles = tiledRect(f.ctx, gui, new THREE.Texture(), 0, 0, 100, 60, 32, '#FFFFFF');
    const pos = positions(tiles.object as Mesh);
    tiles.setOffset(5);
    const a = [...pos];
    tiles.setOffset(37);
    expect([...pos]).toEqual(a);
  });
});

describe('T-TPL-LIB-U5 全景图', () => {
  it('六张面要齐，缺一张就当没有', async () => {
    expect(await loadPanoramaFaces(fakeCtx(PANORAMA_FACES).ctx)).toHaveLength(6);
    expect(await loadPanoramaFaces(fakeCtx(PANORAMA_FACES.slice(0, 5)).ctx)).toBeNull();
  });
});
