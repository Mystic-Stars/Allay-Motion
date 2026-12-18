// 结构编辑器存成用户结构（docs/structures.md 13.4、13.5 的 T-STR-ED-3、T-STR-ED-9）：写成 .nbt 再用 S1 的解析器读回逐格相同、
// 搭建顺序保留；保存的入参校验拒绝畸形数据；编辑器按操作记步号，撤销重做时步号跟着回去。方块名是测试里手写的标识符。
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodeStructureNbt, parseStructure, readNbt } from '../../packages/assets/src/index';
import { UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { SaveStructureRequestSchema } from '../../apps/desktop/src/shared/structures';

async function loadStore() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return import('../../apps/desktop/src/renderer/features/structure-editor/store');
}

const PALETTE = ['minecraft:air', 'test:stone', 'test:stairs[facing=east,half=top]'];
/** 3 × 2 × 2：(0,0,0) 石头第 1 步、(2,0,1) 楼梯第 3 步、(1,1,0) 石头第 2 步 */
function sample() {
  const size: [number, number, number] = [3, 2, 2];
  const blocks = new Uint16Array(12);
  const order = new Uint32Array(12);
  const at = (x: number, y: number, z: number) => (y * 2 + z) * 3 + x;
  blocks[at(0, 0, 0)] = 1;
  order[at(0, 0, 0)] = 1;
  blocks[at(2, 0, 1)] = 2;
  order[at(2, 0, 1)] = 3;
  blocks[at(1, 1, 0)] = 1;
  order[at(1, 1, 0)] = 2;
  return { size, palette: PALETTE, blocks, order, dataVersion: 4790, at };
}

describe('T-STR-ED-3 存成用户结构再读回', () => {
  it('写成游戏的 .nbt 格式（size、palette、稀疏的 blocks、空的 entities），搭建顺序在扩展字段 build_order 里', () => {
    const s = sample();
    const root = readNbt(encodeStructureNbt(s, s.order)).value;
    expect([...root.keys()].sort()).toEqual(['DataVersion', 'blocks', 'build_order', 'entities', 'palette', 'size']);
    expect(Array.from(root.get('build_order') as Int32Array)).toEqual([1, 3, 2]);
  });

  it('用 S1 的解析器读回：逐格相同，order 保留；不给 order 时读回没有 order', () => {
    const s = sample();
    const back = parseStructure(encodeStructureNbt(s, s.order), { id: 'user:' + '0'.repeat(32), name: 'x' });
    expect(back.size).toEqual(s.size);
    for (let i = 0; i < 12; i++) expect(back.palette[back.blocks[i]!]).toBe(s.palette[s.blocks[i]!]);
    expect(Array.from(back.order!)).toEqual(Array.from(s.order));
    expect(parseStructure(encodeStructureNbt(s, null), { id: 'user:' + '0'.repeat(32), name: 'x' }).order).toBeUndefined();
  });

  it('主进程存进用户结构：gzip 的 .nbt、内容哈希的 ID、登记名字；同样的内容再存是同一个 ID', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'allay-save-'));
    try {
      const store = new UserStructureStore(dir);
      const s = sample();
      const r = await store.saveData({ name: '我的小屋', size: s.size, palette: s.palette, blocks: s.blocks, order: s.order, dataVersion: 4790 });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.structure).toMatchObject({ name: '我的小屋', format: 'nbt', size: [3, 2, 2], solid: 3 });
      const raw = await store.readRaw(r.structure.id);
      const back = parseStructure(new Uint8Array(gunzipSync(raw!.bytes)), { id: r.structure.id, name: '我的小屋' });
      expect(Array.from(back.order!)).toEqual(Array.from(s.order));
      const again = await store.saveData({ name: '改个名', size: s.size, palette: s.palette, blocks: s.blocks, order: s.order, dataVersion: 4790 });
      expect(again.ok && again.structure.id).toBe(r.structure.id);
      expect((await store.list()).map((x) => x.name)).toEqual(['改个名']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it('T-STR-ED-3 索引提交失败时回收新文件，并发保存后重开能找到每一条', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'allay-index-'));
  try {
    const store = new UserStructureStore(dir);
    const index = join(store.dir, 'index.json');
    expect(await store.list()).toEqual([]);
    mkdirSync(index, { recursive: true });
    const req = { ...sample(), name: '../../escape' };
    expect(await store.saveData(req)).toEqual({ ok: false, error: 'corrupt' });
    expect(await store.list()).toEqual([]);
    expect(readdirSync(store.dir)).toEqual(['index.json']);
    // 新实例首次读取索引遇到 I/O 错误时也拒绝写入，修复后可以重试。
    const fresh = new UserStructureStore(dir);
    expect(await fresh.saveData(req)).toMatchObject({ ok: false });
    rmSync(index, { recursive: true });
    const results = await Promise.all([1, 2, 3].map((dataVersion) => fresh.saveData({ ...req, dataVersion })));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await new UserStructureStore(dir).list()).toHaveLength(3);
    expect(readdirSync(store.dir).filter((f) => f !== 'index.json').every((f) => /^[a-f0-9]{32}\.nbt$/.test(f))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('T-STR-ED-9 保存的入参校验', () => {
  const ok = () => {
    const s = sample();
    return { name: 'x', size: s.size, palette: s.palette, blocks: s.blocks, order: s.order, dataVersion: null };
  };
  it('合法的通过；畸形的全部拒绝', () => {
    expect(SaveStructureRequestSchema.safeParse(ok()).success).toBe(true);
    const bad: unknown[] = [
      { ...ok(), name: '' },
      { ...ok(), name: 'x'.repeat(201) },
      { ...ok(), size: [0, 2, 2] },
      { ...ok(), size: [3, 2, 3] },
      { ...ok(), palette: ['test:stone'] },
      { ...ok(), palette: ['minecraft:air', 'NOT A BLOCK!'] },
      { ...ok(), blocks: Uint16Array.from({ length: 12 }, () => 9) },
      { ...ok(), blocks: Array.from({ length: 12 }, () => 0) },
      { ...ok(), order: new Uint32Array(5) },
      { ...ok(), dataVersion: 2 ** 31 },
      { ...ok(), dataVersion: -1 },
      { ...ok(), order: new Uint32Array(12).fill(2 ** 31) },
      { ...ok(), replaces: 'minecraft:house' },
      { ...ok(), replaces: '../escape' },
      { ...ok(), extra: 1 },
      null,
    ];
    for (const b of bad) expect(SaveStructureRequestSchema.safeParse(b).success).toBe(false);
  });
});

describe('S6 编辑器记搭建顺序', () => {
  it('每次操作一个步号（框选填充整块同一步）；删掉的清零；撤销重做时步号跟着回去', async () => {
    const st = await loadStore();
    const data = st.emptyStructure([4, 1, 4]);
    data.palette.push('test:stone', 'test:planks');
    st.newStructure([4, 1, 4]);
    st.useStructureEditor.setState({ structure: { data, baked: data.palette.map(() => null), warnings: [], sourceId: null }, selected: 'test:planks', spec: {}, pins: {} });
    st.clearHistory();
    const idx = (x: number, z: number) => z * 4 + x;
    await st.placeAt([0, 0, 0], 'test:stone');
    await st.placeAt([1, 0, 0], 'test:stone');
    st.setTool('select');
    st.clickSelect([0, 0, 2]);
    st.clickSelect([3, 0, 3]);
    await st.fillSelection();
    const order = data.order!;
    expect([order[idx(0, 0)], order[idx(1, 0)]]).toEqual([1, 2]);
    expect(new Set([0, 1, 2, 3].flatMap((x) => [2, 3].map((z) => order[idx(x, z)])))).toEqual(new Set([3]));
    await st.removeAt([0, 0, 0]);
    expect(order[idx(0, 0)]).toBe(0);
    await st.undo();
    expect(order[idx(0, 0)]).toBe(1);
    await st.undo();
    expect(order[idx(0, 2)]).toBe(0);
    await st.redo();
    expect(order[idx(0, 2)]).toBe(3);
  });
});

describe('S6 存之前裁到方块的包围盒', () => {
  it('四周的空气去掉，调色板只留用到的，搭建顺序跟着搬；没有方块时为 null', async () => {
    const st = await loadStore();
    const d = st.emptyStructure([5, 3, 4]);
    d.palette.push('test:unused', 'test:stone');
    const at = (x: number, y: number, z: number) => (y * 4 + z) * 5 + x;
    d.blocks[at(1, 0, 2)] = 2;
    d.order![at(1, 0, 2)] = 4;
    d.blocks[at(3, 1, 1)] = 2;
    d.order![at(3, 1, 1)] = 7;
    const c = st.cropToBlocks(d)!;
    expect(c.size).toEqual([3, 2, 2]);
    expect(c.palette).toEqual(['minecraft:air', 'test:stone']);
    const ci = (x: number, y: number, z: number) => (y * 2 + z) * 3 + x;
    expect(c.blocks[ci(0, 0, 1)]).toBe(1);
    expect(c.blocks[ci(2, 1, 0)]).toBe(1);
    expect(c.order![ci(0, 0, 1)]).toBe(4);
    expect(c.order![ci(2, 1, 0)]).toBe(7);
    expect(Array.from(c.blocks).filter((b) => b !== 0)).toHaveLength(2);
    expect(st.cropToBlocks(st.emptyStructure([2, 2, 2]))).toBeNull();
  });
});
