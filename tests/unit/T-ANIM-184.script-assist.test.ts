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

  it('说明里列的成员真的读得到', async () => {
    const list = JSON.stringify(SCRIPT_LAYER_MEMBERS.map((n) => n.name).filter((n) => n !== 'camera'));
    const doc = make({ layers: [{ id: 'a', name: 'A', type: 'player', size: 100, props: {} }], script: { code: `const l = layer('a');\nonFrame(() => { log(${list}.filter((k) => l[k] === undefined).join()); });` } });
    const player = (async () => ({ object: new THREE.Object3D(), setPose: () => undefined, idleArms: () => ({ rightArm: {}, leftArm: {} }) })) as never;
    const run = await runAnimation(doc, {}, undefined, { player });
    run.instance.update(0);
    expect((run.instance as unknown as { script(): { logs: string[] } }).script().logs.filter(Boolean)).toEqual([]);
  });

  it('每个能做动画的属性都写得进，也都在补全和给外部客户端的指南里', async () => {
    const names = [...ANIM_PROPS];
    expect(SCRIPT_LAYER_MEMBERS.map((n) => n.name)).toEqual(expect.arrayContaining(names));
    expect(scriptGuide().layerProperties.names).toEqual(names);
    // 0.5 在每个属性的范围里；写完读回来，和写的一样才算
    const code = `const l = layer('a'), names = ${JSON.stringify(names)};\nonFrame(() => { for (const k of names) l[k] = 0.5; log(names.filter((k) => l[k] !== 0.5).join()); });`;
    const player = (async () => ({ object: new THREE.Object3D(), setPose: () => undefined, idleArms: () => ({ rightArm: {}, leftArm: {} }) })) as never;
    const run = await runAnimation(make({ layers: [{ id: 'a', name: 'A', type: 'player', size: 100, props: {} }], script: { code } }), {}, undefined, { player });
    run.instance.update(1);
    const { logs, controlled } = (run.instance as unknown as { script(): { logs: string[]; controlled: Record<string, string[]> } }).script();
    expect(logs.filter(Boolean)).toEqual([]);
    expect([...controlled.a!].sort()).toEqual([...names].sort());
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
