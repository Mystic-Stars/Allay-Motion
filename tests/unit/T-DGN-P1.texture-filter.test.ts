// T-DGN-P1：贴图的放大过滤选项（ctx.resources.texture(id, { filter: 'linear' })，docs/template-catalog-dungeons.md P-D1）。
// 像素画默认最近邻，非像素画（地下城的界面框、图标）要线性；缩小时两种都是三线性的多级纹理。
import { describe, expect, it } from 'vitest';
import { displayTexture, EngineResources, textureInfo } from '../../packages/engine/src/resources';

/** three 的过滤常量（测试目录解析不到 three，按数值比） */
const THREE = { NearestFilter: 1003, LinearFilter: 1006, LinearMipmapLinearFilter: 1008 } as const;

function fake(): { res: EngineResources; calls: string[] } {
  const calls: string[] = [];
  const res = new EngineResources(async (kind, id) => {
    calls.push(id);
    if (kind !== 'texture' || id.includes('missing')) return null;
    const data = new Uint8Array(16 * 64 * 4).fill(200);
    return { kind: 'rgba', width: 16, height: 64, data, ...(id.includes('anim') ? { mcmeta: JSON.stringify({ animation: { frametime: 2, interpolate: true } }) } : {}) };
  }, () => undefined);
  return { res, calls };
}
const noWarn = () => undefined;

describe('T-DGN-P1 贴图的放大过滤', () => {
  it('T-DGN-P1-1 默认最近邻；linear 时放大线性、缩小仍是三线性多级纹理', async () => {
    const { res } = fake();
    const near = (await res.texture('allay:a', noWarn))!;
    const lin = (await res.texture('allay:a', noWarn, false, 'linear'))!;
    expect(near.magFilter).toBe(THREE.NearestFilter);
    expect(lin.magFilter).toBe(THREE.LinearFilter);
    for (const t of [near, lin]) {
      expect(t.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(t.generateMipmaps).toBe(true);
    }
  });

  it('T-DGN-P1-2 同一张贴图两种过滤是两个对象、各自缓存；像素和九宫格等信息相同', async () => {
    const { res } = fake();
    const a = await res.texture('allay:b', noWarn, false, 'linear');
    const b = await res.texture('allay:b', noWarn, false, 'linear');
    const c = await res.texture('allay:b', noWarn);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(textureInfo(a!)?.pixels).toEqual(textureInfo(c!)?.pixels);
  });

  it('T-DGN-P1-3 动画贴图（interpolate）的显示贴图也跟着线性', async () => {
    const { res } = fake();
    const lin = (await res.texture('allay:anim', noWarn, false, 'linear'))!;
    expect(displayTexture(lin)).not.toBe(lin);
    expect(displayTexture(lin).magFilter).toBe(THREE.LinearFilter);
    const near = (await res.texture('allay:anim', noWarn))!;
    expect(displayTexture(near).magFilter).toBe(THREE.NearestFilter);
  });

  it('T-DGN-P1-4 可选贴图缺失时照样是 null、不记警告；不认识的过滤值拒绝', async () => {
    const { res } = fake();
    const warns: string[] = [];
    expect(await res.texture('allay:missing', (m) => warns.push(m), true, 'linear')).toBeNull();
    expect(warns).toEqual([]);
    await expect(res.texture('allay:c', noWarn, false, 'bilinear' as 'linear')).rejects.toThrow(RangeError);
  });
});
