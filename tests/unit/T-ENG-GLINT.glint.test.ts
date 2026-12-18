// 附魔光效（glint.ts）：滚动的时间规则、各画法的缩放、叠在物品和盔甲上的方式。
// 期望值按游戏 26.1.2 本机核对的规则另写（docs/decisions.md“附魔光效”）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { addGlint, GLINT_SCALE, GLINT_TEXTURES, glintOffsetAt, glintUv, iconGlintClock } from '../../packages/engine/src/glint';
import { createItemHandle } from '../../packages/engine/src/items';
import { attachArmor } from '../../packages/engine/src/player-armor';
import { createPlayerModel } from '../../packages/engine/src/player-model';
import { EngineResources } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Obj = InstanceType<typeof THREE.Object3D>;
type ShaderMat = InstanceType<typeof THREE.ShaderMaterial>;

const glints = (o: Obj) => {
  const out: InstanceType<typeof THREE.Mesh>[] = [];
  o.traverse((c) => {
    if (c instanceof THREE.Mesh && c.name === 'glint') out.push(c);
  });
  return out;
};
const firstMat = (m: InstanceType<typeof THREE.Mesh>) => (Array.isArray(m.material) ? m.material[0] : m.material) as ShaderMat;

/** 假资源栈：每张贴图都是 16×16 不透明的白图；requested 记下要过的贴图和过滤 */
function fakeResources(missing: readonly string[] = []) {
  const requested: string[] = [];
  const res = new EngineResources(async (kind, id) => {
    if (kind !== 'texture' || missing.includes(id)) return null;
    requested.push(id);
    return { kind: 'rgba', width: 16, height: 16, data: new Uint8Array(16 * 16 * 4).fill(255) };
  }, () => undefined);
  return { res, requested };
}

describe('T-ENG-GLINT 光效的滚动', () => {
  it('毫秒数 = t × 1000 × 0.5 × 8；两层分别 110 秒、30 秒（游戏毫秒）一圈', () => {
    const a = glintOffsetAt(1);
    expect(a.x).toBeCloseTo(4000 / 110000, 9);
    expect(a.y).toBeCloseTo(4000 / 30000, 9);
    // t = 30 s：120000 毫秒，第二层刚好转完 4 圈
    const b = glintOffsetAt(30);
    expect(b.x).toBeCloseTo(10000 / 110000, 9);
    expect(b.y).toBe(0);
    expect(glintOffsetAt(0).toArray()).toEqual([0, 0]);
  });
  it('贴图坐标：先缩放、再转 π/18、再平移 (−o0, o1)', () => {
    const zero = new THREE.Vector2();
    const [x, y] = glintUv([1, 0], zero, 1);
    expect(x).toBeCloseTo(Math.cos(Math.PI / 18), 9);
    expect(y).toBeCloseTo(Math.sin(Math.PI / 18), 9);
    const [x2, y2] = glintUv([0, 0], new THREE.Vector2(0.25, 0.5), 8);
    expect([x2, y2]).toEqual([-0.25, 0.5]);
  });
  it('缩放：盔甲 0.16、实体 0.5；物品按 1024 宽的图集折成 0.125', () => {
    expect(GLINT_SCALE).toEqual({ item: 0.125, entity: 0.5, armor: 0.16 });
  });
  it('引擎每个子帧按 t 更新共用的偏移', () => {
    const { res } = fakeResources();
    res.applyAnimations(2.5);
    expect(res.glintOffset.value.x).toBeCloseTo(10000 / 110000, 9);
    expect(res.glintOffset.value.y).toBeCloseTo(10000 / 30000, 9);
  });
});

describe('T-ENG-GLINT 叠在物品上', () => {
  it('addGlint：每个网格挂一个同几何的光效子网格，加法混合、不写深度，按底层贴图的透明度抠形状', () => {
    const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 }));
    const group = new THREE.Group();
    group.add(mesh);
    const glint = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const remove = addGlint(group, glint, 'item');
    const [g] = glints(group);
    expect(g!.parent).toBe(mesh);
    expect(g!.geometry).toBe(mesh.geometry);
    const m = firstMat(g!);
    expect(m.blending).toBe(THREE.AdditiveBlending);
    expect(m.depthWrite).toBe(false);
    expect(m.uniforms.mask!.value).toBe(map);
    expect(m.uniforms.maskCut!.value).toBe(0.5);
    expect(m.uniforms.scale!.value).toBe(0.125);
    expect(m.uniforms.strength!.value).toBe(0.75);
    remove();
    expect(glints(group)).toHaveLength(0);
  });
  it('single({ glint: true }) 有光效，不写时没有；附魔金苹果、附魔书默认就有，glint: false 可以关掉', async () => {
    const { res, requested } = fakeResources();
    const diamond = await createItemHandle(res, 'minecraft:diamond', () => undefined);
    expect(glints(diamond.single())).toHaveLength(0);
    expect(glints(diamond.single({ glint: true })).length).toBeGreaterThan(0);
    expect(glints(diamond.single({ view: 'gui', glint: true })).length).toBeGreaterThan(0);
    expect(requested).toContain(GLINT_TEXTURES.item);
    const apple = await createItemHandle(res, 'minecraft:enchanted_golden_apple', () => undefined);
    expect(glints(apple.single()).length).toBeGreaterThan(0);
    expect(glints(apple.single({ glint: false }))).toHaveLength(0);
    const stone = await createItemHandle(res, 'minecraft:stone', () => undefined);
    expect(glints(stone.single({ view: 'gui', glint: true })).length).toBeGreaterThan(0);
  });
  it('光效贴图是线性过滤、重复铺开（游戏的 .mcmeta 写了 blur）', async () => {
    const { res } = fakeResources();
    const diamond = await createItemHandle(res, 'minecraft:diamond', () => undefined);
    const t = firstMat(glints(diamond.single({ glint: true }))[0]!).uniforms.glint!.value as InstanceType<typeof THREE.Texture>;
    expect(t.magFilter).toBe(THREE.LinearFilter);
    expect(t.wrapS).toBe(THREE.RepeatWrapping);
    expect(t.wrapT).toBe(THREE.RepeatWrapping);
  });
  it('没有原版素材（光效贴图取不到）时不画光效，也不记警告', async () => {
    const { res } = fakeResources([GLINT_TEXTURES.item]);
    const warnings: string[] = [];
    const diamond = await createItemHandle(res, 'minecraft:diamond', (w) => warnings.push(w));
    expect(glints(diamond.single({ glint: true }))).toHaveLength(0);
    expect(warnings).toEqual([]);
  });
});

describe('T-ENG-GLINT 盔甲的光效', () => {
  it('enchanted 的那一件叠盔甲的光效（缩放 0.16），别的件和玩家本身不叠；光效跟着时钟走', async () => {
    const { res, requested } = fakeResources();
    const skin = new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64);
    const model = createPlayerModel(skin);
    await attachArmor(res, model.parts, { head: { material: 'iron', enchanted: true }, chest: 'diamond' }, () => undefined);
    expect(requested).toContain(GLINT_TEXTURES.armor);
    const all = glints(model.object);
    expect(all.length).toBeGreaterThan(0);
    for (const g of all) {
      expect(g.parent!.name).toBe('armor:head');
      expect(firstMat(g).uniforms.scale!.value).toBe(0.16);
      expect(firstMat(g).uniforms.offset).toBe(res.glintOffset);
    }
  });
  it('皮革附魔：染色底层和花纹层都叠', async () => {
    const { res } = fakeResources();
    const model = createPlayerModel(new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64));
    await attachArmor(res, model.parts, { feet: { material: 'leather', color: '#336699', enchanted: true } }, () => undefined);
    // 两条腿 × 两层
    expect(glints(model.object)).toHaveLength(4);
  });
});

describe('T-ENG-GLINT 物品栏图标停在光效最亮的位置', () => {
  it('在光效贴图上找整件物品平均最亮的偏移，结果按贴图缓存', () => {
    // 32 × 32 的贴图：只有一道竖着的亮带（x 16–23），其余全黑
    const w = 32;
    const pixels = new Uint8Array(w * w * 4);
    for (let y = 0; y < w; y++) for (let x = 16; x < 24; x++) pixels.set([255, 255, 255, 255], (y * w + x) * 4);
    const tex = new THREE.Texture();
    tex.userData = { allay: { pixels, width: w, height: w } };
    const clock = iconGlintClock(tex);
    expect(iconGlintClock(tex)).toBe(clock);
    // 物品上采样的光效贴图坐标大都落在亮带里（t = 0 时全在 x < 0.125 的暗处）
    let bright = 0;
    for (let i = 0; i < 64; i++) {
      const [u] = glintUv([((i % 8) + 0.5) / 8, (Math.floor(i / 8) + 0.5) / 8], clock.glintOffset.value, GLINT_SCALE.item);
      const x = Math.floor(((u % 1) + 1) % 1 * w);
      if (x >= 16 && x < 24) bright++;
    }
    expect(bright).toBeGreaterThan(48);
  });
});
