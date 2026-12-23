// 画皮肤的像素操作和存进皮肤库（docs/model-editor.md 3，T-MDL-23、T-MDL-25 的单元部分）
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { UserSkinStore } from '../../apps/desktop/src/main/resources/skins';
import { encodePng } from '../../apps/desktop/src/renderer/features/cover/png';
import { decodePng } from '../../packages/assets/src';
import { UserTextureStore } from '../../apps/desktop/src/main/resources/user-textures';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { blankSkin, chooseHit, chooseTextureHit, fill, fromHex, isOuter, line, readPixel, stamp, textureSheet, toHex, withoutOuter } from '../../apps/desktop/src/shared/animation/skin-paint';

const RED = fromHex('#FF0000');
let dir = '';
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('T-MDL-20 画皮肤', () => {
  it('认得本体、外层和空白处', () => {
    expect([isOuter(8, 8), isOuter(40, 8), isOuter(20, 20), isOuter(20, 36), isOuter(4, 50), isOuter(20, 50), isOuter(60, 20)]).toEqual([false, true, false, true, true, false, null]);
  });

  it('画笔不越过部件的边，橡皮让外层透明、让本体回到原来的颜色', () => {
    const base = blankSkin();
    const p = base.slice();
    stamp(p, base, [15, 20], 3, 'brush', RED);
    expect(readPixel(p, 14, 20)).toEqual(RED);
    expect(readPixel(p, 16, 20)).toEqual([150, 150, 150, 255]);
    stamp(p, base, [40, 8], 1, 'brush', RED);
    stamp(p, base, [40, 8], 1, 'eraser', RED);
    expect(readPixel(p, 40, 8)).toEqual([0, 0, 0, 0]);
    stamp(p, base, [15, 20], 3, 'eraser', RED);
    expect(p).toEqual(base);
  });

  it('填充只填相连的同色，不串到别的部件；取色、连线', () => {
    const p = blankSkin();
    for (let y = 16; y < 32; y++) p.set(RED, (y * 64 + 24) * 4);
    fill(p, [20, 20], fromHex('#00FF00'));
    expect([readPixel(p, 16, 16), readPixel(p, 24, 20), readPixel(p, 25, 20), readPixel(p, 15, 20)].map(toHex)).toEqual(['#00FF00', '#FF0000', '#969696', '#969696']);
    expect(line([0, 0], [3, 1])).toHaveLength(4);
  });

  it('画本体时穿过外层，画外层时取外层，取色取看得见的', () => {
    const p = blankSkin();
    const hits = [[40, 8], [8, 8]] as const;
    expect(chooseHit(p, hits, false, 'brush')).toEqual([8, 8]);
    expect(chooseHit(p, hits, true, 'brush')).toEqual([40, 8]);
    expect(chooseHit(p, hits, true, 'pick')).toEqual([8, 8]);
    p.set(RED, (8 * 64 + 40) * 4);
    expect(chooseHit(p, hits, false, 'pick')).toEqual([40, 8]);
    expect(readPixel(withoutOuter(p), 40, 8)[3]).toBe(0);
  });

  it('T-MDL-25 存进皮肤库的像素和画的逐字节相同，透明处的颜色也在；一样的不重复存', async () => {
    dir = await mkdtemp(join(tmpdir(), 'allay-skin-'));
    const p = blankSkin();
    for (let i = 0; i < p.length; i++) p[i] = (i * 37) % 256;
    const store = new UserSkinStore(dir);
    const png = await encodePng(p, 64, 64);
    const saved = await store.save('我的皮肤', png);
    if (!('ok' in saved) || !saved.ok) throw new Error('not saved');
    expect(saved.skin).toMatchObject({ name: '我的皮肤', width: 64, height: 64 });
    const image = await decodePng(await readFile(join(dir, 'skins', saved.skin.id, 'skin.png')), async (d) => inflateSync(d));
    expect(Buffer.from(image.data).equals(Buffer.from(p))).toBe(true);
    expect(await store.save('另一个名字', png)).toEqual(saved);
    expect(await store.save('x', new Uint8Array([1, 2, 3]))).toEqual({ ok: false, error: 'not-png' });
  });
});

describe('T-MDL-30 画纹理', () => {
  const image = (id: string, alpha: (x: number, y: number) => number) => {
    const pixels = new Uint8Array(16 * 8 * 4);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) pixels.set([10, 20, 30, alpha(x, y)], (y * 16 + x) * 4);
    return { id, width: 16, height: 8, pixels };
  };
  it('橡皮：物品擦成透明，不透明的方块恢复原来的颜色；不越过边', () => {
    const sword = image('sword', (x) => (x < 4 ? 0 : 255));
    const stone = image('stone', () => 255);
    for (const [{ pixels }, alpha] of [[sword, 0], [stone, 255]] as const) {
      const sheet = textureSheet(16, 8, pixels);
      const p = pixels.slice();
      stamp(p, pixels, [15, 7], 3, 'brush', RED, sheet);
      expect(readPixel(p, 15, 7, 16)).toEqual(RED);
      stamp(p, pixels, [15, 7], 3, 'eraser', RED, sheet);
      expect(readPixel(p, 15, 7, 16)[3]).toBe(alpha);
      if (alpha) expect(p).toEqual(pixels);
    }
    const p = sword.pixels.slice();
    fill(p, [0, 0], RED, textureSheet(16, 8, p));
    expect([readPixel(p, 3, 7, 16), readPixel(p, 4, 7, 16)]).toEqual([RED, [10, 20, 30, 255]]);
  });

  it('落在最近的一张；叠着的那层在这里透明时落到底下那张；取色取看得见的', () => {
    const side = image('side', () => 255);
    const overlay = image('overlay', (_x, y) => (y < 2 ? 255 : 0));
    const at = (y: number, tool: 'brush' | 'pick') => chooseTextureHit([side, overlay], [['overlay', 3, y], ['side', 3, y]], tool)?.image.id;
    expect([at(0, 'brush'), at(5, 'brush'), at(5, 'pick')]).toEqual(['overlay', 'side', 'side']);
    // 物品自己透明的地方也能画，好往外加像素
    expect(chooseTextureHit([overlay], [['overlay', 3, 5], ['overlay', 4, 1]], 'brush')?.pixel).toEqual([3, 5]);
    expect(chooseTextureHit([overlay], [['other', 0, 0]], 'brush')).toBeNull();
  });

  it('T-MDL-32 存下的像素和画的逐字节相同；不是图片的不收；图层只收用户的纹理', async () => {
    dir = await mkdtemp(join(tmpdir(), 'allay-texture-'));
    const store = new UserTextureStore(dir);
    const p = new Uint8Array(16 * 64 * 4).map((_, i) => (i * 37) % 256);
    const png = await encodePng(p, 16, 64);
    const id = await store.save(png);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(await store.save(png)).toBe(id);
    const back = await decodePng((await store.read(id!))!, async (d) => inflateSync(d));
    expect(Buffer.from(back.data).equals(Buffer.from(p))).toBe(true);
    expect(await store.save(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(await store.read('../x')).toBeNull();
    const doc = (ref: string) => ({ ...newAnimationDoc('T', 'B'), layers: [{ id: 'a', name: 'a', type: 'block', block: 'minecraft:stone', textures: { 'minecraft:block/stone': ref }, props: {} }] });
    expect(AnimationDocSchema.safeParse(doc(`user-texture:${id}`)).success).toBe(true);
    for (const bad of ['minecraft:block/dirt', 'user-texture:../x', 'https://example.com/a.png']) expect(AnimationDocSchema.safeParse(doc(bad)).success).toBe(false);
  });
});
