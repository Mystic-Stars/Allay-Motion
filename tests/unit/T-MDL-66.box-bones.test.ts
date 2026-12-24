// 拼方块的模型带骨骼（docs/model-editor.md“拼方块”，T-MDL-66）
import { describe, expect, it } from 'vitest';
import { parseBbmodel } from '../../packages/assets/src/index';
import { addBone, addBox, attachBox, boneUuid, boxModelData, editBone, editBox, pngUrl, readBoxes, removeBone, starterSheet, writeBoxes, type BoxSheet } from '../../apps/desktop/src/shared/animation/box-model';
import { encodePng } from '../../scripts/mascot-bake/png';

const file = (s: BoxSheet) => writeBoxes(s, 'm', pngUrl(new Uint8Array(encodePng({ width: s.width, height: s.height, data: s.pixels }))));
/** 三个方块：0 跟着 a，1 跟着 a 下面的 b，2 不跟 */
function rig(): BoxSheet {
  let s = addBone(starterSheet('box'), 0, 'a')!;
  s = addBone(addBox(s, 0, 'up')!, 1, 'b')!;
  return attachBox(addBox(s, 0, 'east')!, 2, -1);
}
const walk = (value: string) => ({ name: 'walk', loop: 'loop', length: 1, animators: Object.fromEntries([0, 1].map((i) => [boneUuid(i), { name: `n${i}`, type: 'bone', keyframes: [{ channel: 'rotation', time: 0, interpolation: 'linear', data_points: [{ x: value, y: '0', z: '0' }] }] }])) });

describe('T-MDL-66 方块和骨骼', () => {
  it('加骨骼、分方块、设父级和轴心；不成环、不重名', () => {
    const s = rig();
    expect(s.boxes.map((b) => b.bone)).toEqual([0, 1, -1]);
    expect(s.bones).toMatchObject([{ name: 'a', parent: -1, origin: [0, 4, 0] }, { name: 'b', parent: 0, origin: [0, 12, 0] }]);
    expect(editBone(s, 0, { parent: 1 })).toBe(s);
    expect(editBone(s, 0, { parent: 0 })).toBe(s);
    expect(editBone(s, 1, { name: 'a', parent: -1, origin: [1, 2, 3] }).bones[1]).toMatchObject({ name: 'a 2', parent: -1, origin: [1, 2, 3] });
    expect(editBone(s, 1, { name: 'b' }).bones[1]!.name).toBe('b');
    // 只动骨骼时贴图不动；轴心和父级不改变静止的形状
    const moved = editBone(s, 1, { origin: [5, 5, 5], parent: -1 });
    expect(moved.pixels).toBe(s.pixels);
    expect(boxModelData(moved).bounds).toEqual(boxModelData(s).bounds);
    // 复制的方块跟着同一块骨骼
    expect(addBox(s, 1, 'up')!.boxes.at(-1)!.bone).toBe(1);
  });

  it('存成 .bbmodel 再读回来一样，父级写在后面也行；接着还能改形状', () => {
    const s = editBox(rig(), 1, { size: [3, 5, 7], rotation: [0, 20, 0] });
    const text = file(s);
    expect(parseBbmodel(text).issues).toEqual([]);
    expect(parseBbmodel(text).data).toEqual(boxModelData(s));
    expect(readBoxes(text, s)).toEqual(s);
    const late = editBone({ ...s, bones: s.bones.map((b) => ({ ...b, parent: -1 })) }, 0, { parent: 1 });
    expect(readBoxes(file(late), late)!.bones.map((b) => [b.name, b.parent])).toEqual([['b', -1], ['a', 0]]);
  });

  it('文件里的动作原样留着，新旧两种版本读出来都不变；删骨骼时去掉它的那一份，方块归父级', () => {
    for (const version of ['4.10', '5.0'] as const) {
      const s: BoxSheet = { ...rig(), animations: { version, list: [walk('30')] } };
      const text = file(s);
      const back = readBoxes(text, s)!;
      expect(back).toEqual(s);
      expect(parseBbmodel(file(editBox(back, 0, { from: [0, 0, 0] }))).data.animations).toEqual(parseBbmodel(text).data.animations);
      const less = removeBone(back, 0);
      expect(less.bones).toMatchObject([{ name: 'b', parent: -1 }]);
      expect(less.boxes.map((b) => b.bone)).toEqual([-1, 0, -1]);
      expect(parseBbmodel(file(less)).data.animations[0]!.tracks.map((t) => t.bone)).toEqual([0]);
    }
  });

  it('写不回去的仍然只能画：藏起来的骨骼、编号重复、大纲里漏了方块', () => {
    const s = rig();
    const change = (f: (raw: { outliner: (string | Record<string, unknown>)[] }) => void) => {
      const raw = JSON.parse(file(s)) as { outliner: (string | Record<string, unknown>)[] };
      f(raw);
      return readBoxes(JSON.stringify(raw), s);
    };
    const group = (raw: { outliner: (string | Record<string, unknown>)[] }) => raw.outliner.find((n) => typeof n === 'object') as Record<string, unknown>;
    expect(change(() => undefined)).not.toBeNull();
    expect(change((r) => { group(r).visibility = false; })).toBeNull();
    expect(change((r) => { r.outliner.push({ ...group(r), children: [] }); })).toBeNull();
    expect(change((r) => { r.outliner = r.outliner.filter((n) => typeof n === 'object'); })).toBeNull();
  });
});
