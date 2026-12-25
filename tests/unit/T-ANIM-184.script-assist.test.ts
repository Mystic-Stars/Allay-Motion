// 脚本的补全说明和例子（docs/animation-editor.md 15.7）。
import { describe, expect, it } from 'vitest';
import { compileScript, SCRIPT_API } from '../../apps/desktop/src/shared/animation/script';
import { SCRIPT_LAYER_MEMBERS, SCRIPT_NAMES } from '../../apps/desktop/src/shared/animation/script-api';
import { SCRIPT_EXAMPLES, scriptExample } from '../../apps/desktop/src/shared/animation/script-examples';
import { scriptGuide } from '../../apps/desktop/src/shared/animation/script-guide';
import { ANIM_PROPS, AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, THREE } from './helpers/anim-runtime';

const make = (extra: object = {}) =>
  AnimationDocSchema.parse({
    ...newAnimationDoc('A', 'B'),
    duration: 2,
    camera: { type: 'perspective', fov: 40 },
    layers: ['a', 'b'].map((id) => ({ id, name: `${id} name`, type: 'block', block: 'minecraft:stone', size: 100, props: {} })),
    ...extra,
  });

describe('T-ANIM-184 脚本的补全和例子', () => {
  it('说明和脚本里真正能用的名字一一对应，两种语言都有', () => {
    expect(SCRIPT_NAMES.map((n) => n.name).sort()).toEqual([...SCRIPT_API].sort());
    for (const n of [...SCRIPT_NAMES, ...SCRIPT_LAYER_MEMBERS]) expect([n.doc['zh-CN'], n.doc.en].every(Boolean), n.name).toBe(true);
  });

  /** 每种图层一份：脚本在它们身上能写的属性合起来就是全部 */
  const KINDS: [string, object, object?][] = [
    ['block', { type: 'block', block: 'minecraft:stone', size: 60 }],
    ['player', { type: 'player', size: 100 }],
    ['entity', { type: 'entity', entity: 'minecraft:pig', size: 100 }],
    ['structure', { type: 'structure', structure: '' }],
    ['cell', { type: 'cell', parent: 'home', at: [0, 0, 0] }, { id: 'home', name: 'home', type: 'structure', structure: '', props: {} }],
    ['bone', { type: 'bone', parent: 'home', bone: 'arm' }, { id: 'home', name: 'home', type: 'model', model: '', props: {} }],
    ['rope', { type: 'fx', kind: 'rope' }],
    ['rain', { type: 'fx', kind: 'rain' }],
    ['text', { type: 'text', text: 'Hi', size: 60 }],
    ['group', { type: 'group', composite: true, scene3d: true }],
    ['light', { type: 'light', kind: 'ambient', parent: 'home' }, { id: 'home', name: 'home', type: 'group', composite: true, scene3d: true, props: {} }],
  ];
  /** 脚本说这个图层有哪些属性：写一个没有的，错误里会列出来 */
  const propsOf = async (layers: object[]): Promise<string[]> => {
    const fail = await runAnimation(make({ layers, script: { code: `onFrame(() => { layer('a').set({ nothing: 1 }); });` } })).then(() => '', (e: unknown) => String((e as Error).message));
    return /it has (.+)$/m.exec(fail)![1]!.split(', ');
  };

  it('每个能做动画的属性都有图层写得进，文档也收；补全和给外部客户端的指南里都有', async () => {
    const names = [...ANIM_PROPS];
    expect(SCRIPT_LAYER_MEMBERS.map((n) => n.name)).toEqual(expect.arrayContaining(names));
    expect(scriptGuide().layerProperties.names).toEqual(names);
    const seen = new Set<string>();
    for (const [kind, fields, home] of KINDS) {
      const layersWith = (props: object) => [{ id: 'a', name: 'A', props, ...fields }, ...(home ? [home] : [])];
      const own = await propsOf(layersWith({}));
      own.forEach((p) => seen.add(p));
      // 脚本能写的，转成关键帧以后文档要收；文档不收的，脚本也不给写
      expect(names.filter((p) => AnimationDocSchema.safeParse({ ...make(), layers: layersWith({ [p]: 0.5 }) }).success).sort(), kind).toEqual([...own].sort());
    }
    expect([...seen].sort()).toEqual([...names].sort());
  });

  it('写进去的读得回来：开合、裂纹、看向、表情、受伤、叠加层强度', async () => {
    const player = (async () => ({ object: new THREE.Object3D(), setPose: () => undefined, idleArms: () => ({ rightArm: {}, leftArm: {} }) })) as never;
    const names = await propsOf([{ id: 'a', name: 'A', type: 'entity', entity: 'minecraft:pig', size: 100, props: {} }]);
    expect(names).toEqual(expect.arrayContaining(['gaze', 'hurt', 'fall', 'overlay1']));
    const mine = [...names, 'eyeX', 'mouthOpen'];
    const code = `const l = layer('a'), names = ${JSON.stringify(mine)};\nonFrame(() => { log(names.filter((k) => l[k] === undefined).join()); for (const k of names) l[k] = 0.5; log(names.filter((k) => l[k] !== 0.5).join()); });`;
    const run = await runAnimation(make({ layers: [{ id: 'a', name: 'A', type: 'player', size: 100, props: {} }], script: { code } }), {}, undefined, { player });
    run.instance.update(1);
    const { logs, controlled } = (run.instance as unknown as { script(): { logs: string[]; controlled: Record<string, string[]> } }).script();
    expect(logs.filter(Boolean)).toEqual([]);
    expect([...controlled.a!].sort()).toEqual([...mine].sort());
  });

  it.each(SCRIPT_EXAMPLES)('例子 %s 编译得过、跑得起来，用不上时不给', async (kind) => {
    for (const language of ['zh-CN', 'en'] as const) {
      const code = scriptExample(kind, make(), language)!;
      const compiled = compileScript(code);
      expect(compiled.ok && true, JSON.stringify(compiled)).toBe(true);
      const run = await runAnimation(make({ script: { code } }));
      run.instance.update(1);
      const { controlled } = (run.instance as unknown as { script(): { controlled: Record<string, string[]> } }).script();
      expect(controlled).toEqual({ swarm: { a: ['x', 'y', 'rotY'] }, stagger: { a: ['x', 'y'], b: ['x', 'y'] }, orbit: { $camera: expect.arrayContaining(['x', 'y', 'z', 'yaw']) as never } }[kind]);
    }
    expect(scriptExample(kind, make({ layers: [], camera: { type: 'ortho' } }), 'en')).toBeNull();
  });
});
