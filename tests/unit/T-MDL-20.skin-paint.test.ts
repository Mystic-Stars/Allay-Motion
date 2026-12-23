// 画皮肤的像素操作和存进皮肤库（docs/model-editor.md 3，T-MDL-23、T-MDL-25 的单元部分）
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { UserSkinStore } from '../../apps/desktop/src/main/resources/skins';
import { encodePng } from '../../apps/desktop/src/renderer/features/cover/png';
import { decodePng } from '../../packages/assets/src';
import { blankSkin, chooseHit, fill, fromHex, isOuter, line, readPixel, stamp, toHex, withoutOuter } from '../../apps/desktop/src/shared/animation/skin-paint';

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
