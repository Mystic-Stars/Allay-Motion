// 新建模型、拼方块（docs/model-editor.md，T-MDL-40、T-MDL-41）
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseBbmodel } from '../../packages/assets/src/index';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { addBox, boxAt, boxModelData, boxPaintSheet, editBox, MAX_BOXES, pngUrl, readBoxes, rearrange, removeBox, starterSheet, writeBoxes, type BoxSheet } from '../../apps/desktop/src/shared/animation/box-model';
import { encodePng } from '../../scripts/mascot-bake/png';
import { robotModel } from './helpers/bbmodel-fixtures';

const file = (s: BoxSheet) => writeBoxes(s, 'm', pngUrl(new Uint8Array(encodePng({ width: s.width, height: s.height, data: s.pixels }))));
/** 每个长方体的每个面涂一种颜色 */
const coloured = (s: BoxSheet): BoxSheet => {
  const pixels = s.pixels.slice();
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) {
      const at = boxAt(s.boxes, [x, y]);
      if (at) pixels.set([40 + at.index * 50, at.face.charCodeAt(0), at.face.length * 20, 255], (y * s.width + x) * 4);
    }
  return { ...s, pixels };
};
const colourAt = (s: BoxSheet, index: number, face: string) => {
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) {
      const at = boxAt(s.boxes, [x, y]);
      if (at?.index === index && at.face === face) return [...s.pixels.subarray((y * s.width + x) * 4, (y * s.width + x) * 4 + 4)];
    }
  return null;
};

describe('T-MDL-40 拼方块', () => {
  it('从一个方块起，贴着面加、移动、改大小、删除；画过的颜色跟着方块走', () => {
    const start = coloured(starterSheet('方块'));
    const two = addBox(start, 0, 'up')!;
    expect(two.boxes.map((b) => [b.name, b.from])).toEqual([['方块', [-4, 0, -4]], ['方块 2', [-4, 8, -4]]]);
    for (const face of ['up', 'down', 'north', 'south', 'east', 'west']) expect(colourAt(two, 1, face)).toEqual(colourAt(start, 0, face));

    const moved = editBox(two, 1, { from: [0, 9, -4] });
    expect(moved.boxes[1]!.origin).toEqual([4, 5, 0]);
    expect(moved.pixels).toBe(two.pixels);

    const long = editBox(moved, 1, { size: [2, 20, 3] });
    expect(long.boxes[1]!.size).toEqual([2, 20, 3]);
    for (const index of [0, 1]) for (const face of ['up', 'north', 'west']) expect(colourAt(long, index, face)).toEqual(colourAt(start, 0, face));
    expect(removeBox(long, 0).boxes.map((b) => b.name)).toEqual(['方块 2']);
    expect(removeBox(start, 0)).toBe(start);

    let many = start;
    while (many.boxes.length < MAX_BOXES) many = addBox(many, 0)!;
    expect(addBox(many, 0)).toBeNull();
    // 每个长方体的展开图各占各的
    const area = many.boxes.reduce((n, b) => n + 2 * (b.size[0] * b.size[1] + b.size[1] * b.size[2] + b.size[0] * b.size[2]), 0);
    const sheet = boxPaintSheet(many);
    let used = 0;
    for (let y = 0; y < many.height; y++) for (let x = 0; x < many.width; x++) if (sheet.region(x, y) >= 0) used++;
    expect(used).toBe(area);
  });

  it('存成 .bbmodel 再读回来一样；编辑中的形状就是存下来的形状', () => {
    let s = addBox(coloured(starterSheet('a')), 0, 'east')!;
    s = editBox(editBox(s, 1, { size: [3, 5, 7] }), 1, { rotation: [0, 22.5, 10], from: [4.5, 1, -2] });
    const text = file(s);
    const saved = parseBbmodel(text);
    expect(saved.issues).toEqual([]);
    expect(saved.data).toEqual(boxModelData(s));
    expect(readBoxes(text, s)).toEqual(s);
    expect(file(s)).toBe(text);
    // 往上贴的那一面真的贴着：北面朝外的颜色画在 −z 那一侧
    const north = saved.data.parts[0]!.faces.find((f) => f.normals[0]![2] === -1)!;
    const [u, v] = [0, 1].map((k) => north.uv.reduce((n, p) => n + p[k]!, 0) / 4) as [number, number];
    expect(boxAt(s.boxes, [Math.floor(u * s.width), Math.floor(v * s.height)])).toEqual({ index: 0, face: 'north' });
  });

  it('写回去会丢东西的不让改形状：骨骼、动作、镜像、小数大小', () => {
    const s = starterSheet('a');
    const change = (f: (raw: { elements: Record<string, unknown>[]; [k: string]: unknown }) => void) => {
      const raw = JSON.parse(file(s)) as { elements: Record<string, unknown>[] };
      f(raw);
      return readBoxes(JSON.stringify(raw), s);
    };
    expect(change(() => undefined)).not.toBeNull();
    expect(readBoxes(JSON.stringify(robotModel()), s)).toBeNull();
    expect(readBoxes('{', s)).toBeNull();
    expect(change((r) => { r.groups = [{ uuid: 'g' }]; })).toBeNull();
    expect(change((r) => { r.animations = [{ name: 'x' }]; })).toBeNull();
    expect(change((r) => { r.elements[0]!.mirror_uv = true; })).toBeNull();
    expect(change((r) => { r.elements[0]!.to = [4, 8.5, 4]; })).toBeNull();
    expect(change((r) => { r.elements[0]!.inflate = 0.5; })).toBeNull();
    // 两个方块共用一块贴图：拆开，各画各的
    const shared = rearrange(s, [{ box: s.boxes[0]!, like: 0 }, { box: { ...s.boxes[0]!, from: [4, 0, -4] }, like: 0 }]);
    const raw = JSON.parse(file(shared)) as { elements: { uv_offset: number[] }[] };
    raw.elements[1]!.uv_offset = raw.elements[0]!.uv_offset;
    const split = readBoxes(JSON.stringify(raw), shared)!;
    expect(split.boxes[0]!.uv).not.toEqual(split.boxes[1]!.uv);
  });
});

describe('T-MDL-41 编辑器存进模型库', () => {
  let dir = '';
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
  it('存成新的一个，内容相同时是已有的那个；坏内容不收', async () => {
    dir = await mkdtemp(join(process.cwd(), '.mdl-'));
    const store = new UserModelStore(dir);
    const s = starterSheet('a');
    const bytes = new TextEncoder().encode(file(s));
    const first = await store.save('新模型', bytes);
    expect(first).toMatchObject({ ok: true, model: { name: '新模型', bones: 0, faces: 6, issues: [] } });
    expect(await store.save('别的名字', bytes)).toEqual(first);
    const next = await store.save('新模型', new TextEncoder().encode(file(addBox(s, 0, 'up')!)));
    expect(next).toMatchObject({ ok: true, model: { faces: 12 } });
    expect(await store.list()).toHaveLength(2);
    expect(await store.save('x', new TextEncoder().encode('{'))).toMatchObject({ ok: false, error: 'not-json' });
    // 只有文件头的贴图不能存
    expect(await store.save('x', new TextEncoder().encode(writeBoxes(s, 'm', pngUrl(new Uint8Array(33)))))).toMatchObject({ ok: false, error: 'bad-texture' });
  });
});
