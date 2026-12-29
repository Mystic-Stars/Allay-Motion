import type { BakedBlock, StructureData } from '../../packages/assets/src';
import { describe, expect, it } from 'vitest';
import { defaultDuel, defaultMining } from '../../apps/desktop/src/shared/animation/event-plan';
import { arrangeEvent } from '../../apps/desktop/src/shared/animation/event-sequence';
import { eventCues } from '../../apps/desktop/src/shared/animation/event-cues';
import { blockGround, type GroundStructure } from '../../apps/desktop/src/shared/animation/ground';
import { FootRequestSchema, footEvents } from '../../apps/desktop/src/shared/animation/foot-events';
import { inspectAnimation, type QualityOptions } from '../../apps/desktop/src/shared/animation/quality';
import { frameQualityNotes, qualityChecklist } from '../../apps/desktop/src/shared/animation/quality-notes';
import { observed } from '../../apps/desktop/src/shared/animation/quality-timeline';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { ProjectMediaItem } from '../../apps/desktop/src/shared/project-media';

const output = { width: 1920, height: 1080, fps: 30 };
const doc = (layers: object[], rest: object = {}) => AnimationDocSchema.parse({ ...newAnimationDoc('Private name', undefined, { blank: true }), layers, ...rest });
const p = { id: 'a', type: 'player', name: 'Private actor', size: 100, action: 'still', props: {} };
const scene = { id: 'set', name: 'Set', type: 'group', composite: true, scene3d: true };
const line = (x: number, t = 2) => ({ keys: [{ t: 0, v: 0 }, { t, v: x }] });
const ease = () => (v: number) => v;
function scan(d: AnimationDoc, options: QualityOptions = {}) {
  const check = inspectAnimation(d, output, ease, options);
  for (;;) {
    const result = check.next();
    if (result.done) return result.value;
  }
}
const codes = (d: AnimationDoc, options?: QualityOptions) => scan(d, options).issues.map((i) => i.code);

describe('T-ANIM-QA 本地质量检查', () => {
  it('默认双人和采矿编排中的短暂挥击接触、走位及换景不刷屏', () => {
    const actor = { source: 'default', model: 'wide' } as const;
    for (const plan of [defaultDuel(0.5), defaultMining(0.5, 'Gold')]) {
      const event = arrangeEvent(doc([]), { plan, lead: actor, ...(plan.kind === 'duel' && { rival: actor }) }, output, 'en', (key) => key);
      if ('error' in event) throw new Error(event.error);
      expect(scan(event.doc).issues).toEqual([]);
    }
  });
  it('脚滑按两脚近地时的水平位移判断，合并重复提示，不动原文档', () => {
    const role = { ...p, action: 'walk', props: { x: line(600) } };
    const animation = doc([role]);
    const before = structuredClone(animation);
    const a = scan(animation);
    expect(a.issues).toMatchObject([{ code: 'slide', layer: 'a', repair: { type: 'plant', affected: { from: 0, to: 2 } } }]);
    expect(a).toEqual(scan(animation));
    expect(animation).toEqual(before);
    expect(codes(doc([{ ...role, ik: { leftFoot: {} } }]))).toEqual([]);
    expect(codes(doc([{ ...role, props: { x: line(600), y: line(500) } }]))).toEqual([]);
    expect(scan(doc([{ ...role, locked: true }])).issues[0]).not.toHaveProperty('repair');
    expect(codes(doc([p]))).toEqual([]);
  });

  it('只有结构真实朝上表面可作地面，空洞和不存在的结构都不报浮空', () => {
    const quad = { dir: 'up', pos: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0] };
    const block = { parts: [{ choices: [{ weight: 1, quads: [quad] }] }], fluid: null } as unknown as BakedBlock;
    const floor: GroundStructure = { data: { size: [3, 1, 3], blocks: new Uint16Array(9).fill(1) } as unknown as StructureData, baked: [null, block] };
    const structures = new Map([['floor', floor]]);
    const base = { id: 'floor', name: 'Floor', type: 'structure', structure: 'minecraft:test', size: 100, parent: 'set', props: { y: -250 } };
    const actor = { ...p, parent: 'set' };
    const animation = doc([scene, base, actor]);
    expect(codes(animation)).toEqual([]);
    expect(scan(animation, { structures }).issues).toEqual([expect.objectContaining({ code: 'float', amount: 0.5, repair: { type: 'ground', y: -50 } })]);
    expect(codes(doc([scene, base, { ...actor, props: { y: -50 } }]), { structures })).toEqual([]);
    expect(scan(doc([scene, base, { ...actor, props: { y: line(0) } }]), { structures }).issues[0]).not.toHaveProperty('repair');
    const cube = { type: 'block', block: 'minecraft:stone', id: 'cube', name: 'Cube', parent: 'set', size: 100, props: { y: -200 } };
    const single = new Map([['cube', blockGround(cube.block, block)]]);
    expect(scan(doc([scene, cube, actor]), { structures: single }).issues).toEqual([expect.objectContaining({ code: 'float', amount: 0.5 })]);
    floor.data.blocks.fill(0);
    expect(codes(animation, { structures })).toEqual([]);
  });

  it('生成过的脚步声只有时刻改变时允许对齐。路径再变时只提示重算，不把脚步声移回过期落点', () => {
    const src = doc([{ ...p, action: 'walk', props: { z: line(400) } }]);
    const r = footEvents(src, FootRequestSchema.parse({ layer: 'a', sounds: true }), ease, null, new Set(['minecraft:block.stone.step']), () => '');
    if ('error' in r) throw new Error(r.error);
    const moved = structuredClone(r.doc);
    const s = moved.sounds[0]!;
    const start = s.at;
    s.at += 0.1;
    expect(scan(moved).issues).toEqual([expect.objectContaining({ code: 'offset', repair: { type: 'sound', at: start } })]);
    const changed = structuredClone(moved);
    changed.layers[0]!.props.z = line(500);
    expect(codes(changed)).toEqual(['stale']);
  });

  it('躯干和武器持续相交才提示，只在同一个三维空间比较深度', () => {
    const player = { ...p, parent: 'set' };
    const b = { ...player, id: 'b', props: { x: 8 } };
    const sword = { parent: 'set', id: 'weapon', name: 'W', type: 'item', item: 'minecraft:iron_sword', props: {} };
    expect(codes(doc([scene, player, sword]))).toEqual(['weapon']);
    expect(codes(doc([scene, player, { ...sword, item: 'minecraft:apple' }]))).toEqual([]);
    expect(codes(doc([scene, player, b]))).toEqual(['body']);
    expect(codes(doc([scene, player, { ...b, to: 0.2 }]))).toEqual([]);
    expect(codes(doc([scene, player, { ...b, props: { z: 400 } }]))).toEqual([]);
    expect(codes(doc([p, { ...p, id: 'b' }]))).toEqual([]);
    const armed = { ...p, items: { mainHand: 'minecraft:diamond_sword' } };
    expect(codes(doc([armed]))).toEqual([]);
    // 持物的手臂默认前抬 18 度。向后推一个像素时握点还在胸前，三个像素时已进躯干。
    expect(codes(doc([{ ...armed, props: { mainHandX: 6, mainHandY: 6, mainHandZ: -1 } }]))).toEqual([]);
    expect(codes(doc([{ ...armed, props: { mainHandX: 6, mainHandY: 6, mainHandZ: -3 } }]))).toEqual(['weapon']);
  });

  it('尊重合成局部时钟、主时间范围、独显、隐藏、透明度和短暂入场', () => {
    const out = { ...p, parent: 'set', props: { x: 3000 } };
    const d = doc([{ ...scene, offset: 1, length: 1 }, out]);
    expect(scan(d).issues).toEqual([expect.objectContaining({ code: 'outside', at: 1 })]);
    expect(codes(d, { range: { from: 0, to: 0.9 } })).toEqual([]);
    expect(codes(doc([scene, { ...out, to: 0.29 }]))).toEqual([]);
    expect(codes(doc([scene, { ...out, hidden: true }]))).toEqual([]);
    expect(codes(doc([scene, out, { ...p, id: 'b', solo: true }]))).toEqual([]);
    expect(codes(doc([{ ...scene, props: { opacity: 0 } }, out]))).toEqual([]);
    expect(codes(doc([scene, { ...out, props: { x: 990 } }]))).toEqual([]);
    expect(codes(doc([scene, out], { script: { code: 'throw new Error()' } }))).toEqual([]);
  });

  it('同一角色两次持续出画可分别定位，运动镜头背后也检查，隐藏区间不计', () => {
    const x = { keys: [{ t: 0, v: 3000, ease: 'hold' }, { t: 0.6, v: 0, ease: 'hold' }, { t: 1, v: -3000 }] };
    expect(scan(doc([{ ...p, props: { x } }])).issues).toMatchObject([
      { code: 'outside', at: 0, layer: 'a' }, { code: 'outside', at: 1, layer: 'a' },
    ]);
    const camera = { type: 'perspective', fov: 50, motion: { keys: [{ t: 0, fov: 50 }] } };
    const behind = { ...p, parent: 'g', props: { z: 4000 } };
    const parent = { id: 'g', type: 'group', name: 'Parent', from: 0.5, to: 1.5 };
    expect(scan(doc([parent, behind], { camera })).issues).toMatchObject([{ code: 'outside', at: 0.5, layer: 'a' }]);
    expect(scan(doc([parent, { ...behind, from: 1.6 }], { camera })).issues).toEqual([]);
  });

  it('脚底支撑面不在同一高度或只检查局部时不建议整层落地', () => {
    const block = (h: number) => ({
      parts: [{ choices: [{ weight: 1, quads: [{ dir: 'up', pos: [0, h, 0, 0, h, 1, 1, h, 1, 1, h, 0] }] }] }], fluid: null,
    }) as unknown as BakedBlock;
    const floor: GroundStructure = { data: { size: [2, 1, 1], blocks: new Uint16Array([1, 2]) } as unknown as StructureData, baked: [null, block(1), block(0.5)] };
    const structures = new Map([['floor', floor]]);
    const d = doc([scene, { id: 'floor', type: 'structure', name: 'Floor', structure: 'minecraft:test', size: 100, parent: 'set', props: { y: -250 } }, { ...p, parent: 'set' }]);
    const uneven = scan(d, { structures }).issues[0]!;
    expect(uneven.code).toBe('float');
    expect(uneven.repair).toBeUndefined();
    floor.data.blocks.fill(1);
    expect(scan(d, { structures }).issues[0]?.repair).toMatchObject({ type: 'ground', y: -50 });
    expect(scan(d, { structures, range: { from: 0.75, to: 1.75 } }).issues[0]?.repair).toBeUndefined();
  });

  it('镜头突变排除有意的分镜切换，非活动机位和缓慢变焦', () => {
    const cam = (t: number) => ({ type: 'perspective', fov: 45, motion: { keys: [{ t: 0, fov: 45 }, { t, yaw: 90, fov: 45 }] } });
    expect(codes(doc([], { camera: cam(1 / 30) }))).toEqual(['jump']);
    expect(codes(doc([], { camera: cam(1) }))).toEqual([]);
    const world = { ...scene, camera: cam(1 / 30), shots: { main: 'Main', cameras: [{ id: 'b', name: 'B', camera: cam(1 / 30) }], cuts: [{ t: 0, camera: 'main' }, { t: 1 / 30, camera: 'b' }] } };
    expect(codes(doc([world]))).toEqual([]);
    const cuts = [{ t: 0, camera: 'main' }, { t: 0.5, camera: 'b' }, { t: 0.55, camera: 'main' }];
    const flash = { ...world, camera: cam(1), shots: { ...world.shots, cuts } };
    expect(scan(doc([flash])).issues).toMatchObject([{ code: 'flash', at: 0.5, until: 0.55, layer: 'set' }]);
    expect(codes(doc([flash], { cutTime: 0.53 }))).toEqual([]);
    expect(codes(doc([{ ...flash, hidden: true }]))).toEqual([]);
    expect(codes(doc([{ ...flash, shots: { ...flash.shots, cuts: [...cuts.slice(0, 2), { t: 1, camera: 'main' }] } }]))).toEqual([]);
  });

  it('事件按同一编号匹配，排除短于一帧的偏移、静音和独立环境声；保留手工调整', () => {
    const plan = defaultDuel(0);
    const event = { id: 'event-1', name: 'Event', type: 'group', eventSequence: { version: 1, language: 'en', aspect: 1, plan } };
    const sounds = eventCues(plan).filter((c) => c.sound).map((c) => ({ id: 'event-1-' + c.key, sound: c.sound, at: c.at }));
    const markers = sounds.map((s) => ({ id: s.id, t: s.at }));
    const check = (values: object) => scan(doc([event], { markers, sounds: [
      { ...sounds[0], ...values }, ...sounds.slice(1), { sound: 'minecraft:ambient', at: 0.9 },
    ] })).issues;
    expect(check({ at: sounds[0]!.at + 1 / 30 })).toEqual([]);
    expect(check({ at: 1, muted: true })).toEqual([]);
    expect(check({ at: sounds[0]!.at - 0.08 })).toEqual([expect.objectContaining({ amount: -80, code: 'offset', repair: { type: 'sound', at: sounds[0]!.at } })]);
    expect(check({ at: 1, offset: 0.05 })[0]).not.toHaveProperty('repair');
    expect(check({ at: 1, sound: 'minecraft:alternate' })[0]).not.toHaveProperty('repair');
    expect(check({ id: 'independent' }).map((i) => i.code)).toEqual(['lostCue']);
    expect(observed('offset')).toBe(true);
    expect(observed('outside')).toBe(false);
  });

  it('素材检查排除仅供参考、未核验和封面快照，复制与 MCP 不包含私有文本或素材信息', () => {
    const item: ProjectMediaItem = { kind: 'skin', id: 'private-id', name: 'Private image', uses: [{ layerId: 'a', label: 'Private layer' }], status: 'missing' };
    const animation = doc([{ ...p, props: { x: 4000 } }]);
    const media: ProjectMediaItem[] = [item, { ...item, previewOnly: true }, { ...item, status: 'unverified' }, { ...item, uses: [{ ...item.uses[0]!, coverVersion: 'v1' }] }];
    const { issues } = scan(animation, { media });
    expect(issues.map((i) => i.code)).toEqual(['missing', 'outside']);
    const checklist = qualityChecklist(animation, issues);
    expect(checklist).toContain('layers[0]');
    expect(checklist).not.toMatch(/private/i);
    const notes = frameQualityNotes(animation, issues, [0.2], 1);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/Estimate.* · a · /);
    expect(notes[0]).not.toMatch(/private/i);
    expect(frameQualityNotes(animation, issues, [0.2], 0)).toEqual([]);
  });

  it('同一素材在多个图层上各列一次，通过普通父级、合成偏移和时间重映射寻找实际入点', () => {
    const media: ProjectMediaItem[] = [{
      kind: 'skin', id: 'not-shared', name: 'Secret', status: 'missing',
      uses: ['a', 'a', 'b', 'hidden'].map((layerId) => ({ layerId, label: 'not-shared' })),
    }];
    const d = doc([
      { type: 'group', name: 'G', id: 'group', composite: true, offset: 0.5 },
      { type: 'group', name: 'Late', id: 'late', parent: 'group', from: 0.25 },
      { ...p, parent: 'late' },
      { type: 'group', name: 'Delay', id: 'delay', composite: true, remap: { keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } },
      { ...p, id: 'b', parent: 'delay', from: 0.5 },
      { type: 'group', id: 'off', name: 'Off', hidden: true },
      { ...p, id: 'hidden', parent: 'off' },
    ]);
    expect(scan(d, { media }).issues).toMatchObject([
      { code: 'missing', at: 0.75, layer: 'a' }, { code: 'missing', at: 1, layer: 'b' },
    ]);
  });

  it('长片有明确采样预算，缩小工作区恢复密集检查', () => {
    const animation = doc([{ ...p, props: { x: 3000 } }], { duration: 300 });
    expect(scan(animation)).toMatchObject({ sparse: true, samples: 1440, issues: [{ code: 'outside' }] });
    expect(scan(animation, { range: { from: 290, to: 295 } })).toMatchObject({ sparse: false, samples: 60, issues: [{ code: 'outside', at: 290 }] });
  });
});
