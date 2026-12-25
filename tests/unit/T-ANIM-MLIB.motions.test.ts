// T-ANIM-MLIB：个人动作库——存取、改名、导入导出、坏文件；从库里放到角色上；预览的小人和真正的模型关节方向一致。
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MotionStore } from '../../apps/desktop/src/main/motion-store';
import { BUILTIN_CLIPS } from '../../apps/desktop/src/shared/animation/clip-library';
import { cutClip, placeClip, type ClipContent } from '../../apps/desktop/src/shared/animation/clips';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { figureAt, flatten } from '../../apps/desktop/src/shared/animation/motion-figure';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { createPlayerHandle } from '../../packages/engine/src/player-model';
import { makeDataTexture } from '../../packages/engine/src/resources';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { THREE } from './helpers/anim-runtime';
import { log } from './helpers/template-fixtures';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const wave = { name: '挥手', category: '日常', length: 1, tracks: { rightArmZ: [{ t: 0, v: 0 }, { t: 1, v: 120 }] } };

describe('T-ANIM-MLIB 存取', () => {
  let root: string;
  let store: MotionStore;
  let clock = 0;
  const open = () => new MotionStore(root, log, () => new Date(Date.UTC(2026, 11, 25, 8, 0, clock++)));
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'allay-motions-'));
    store = open();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('存、改名、改分类、删；重开后还在，新存的在前', async () => {
    const a = await store.save(wave);
    const b = await store.save({ ...wave, name: 'B' });
    if (!a.ok || !b.ok) throw new Error('save failed');
    expect(await store.update(a.motion.id, { name: '招手', category: '' })).toMatchObject({ ok: true, motion: { name: '招手', category: '', createdAt: a.motion.createdAt } });
    expect((await open().list()).map((m) => m.name)).toEqual(['B', '招手']);
    expect(await store.remove(b.motion.id)).toBe(true);
    expect(await store.remove(b.motion.id)).toBe(false);
    expect(await store.update(b.motion.id, { name: 'x' })).toBeNull();
    expect((await open().list()).map((m) => m.id)).toEqual([a.motion.id]);
  });

  it('导出整个库再导入：一样的跳过，在另一台机器上全部加进来', async () => {
    const a = await store.save(wave);
    const b = await store.save({ ...wave, name: 'B', bones: { lid: { rotX: [{ t: 0, v: 5 }] } } });
    if (!a.ok || !b.ok) throw new Error('save failed');
    const text = await store.contents([a.motion.id, b.motion.id]);
    const file = join(root, 'all.allaymotion');
    writeFileSync(file, text!);
    expect(await store.importFile(file)).toEqual({ ok: true, added: 0, skipped: 2 });
    const other = new MotionStore(join(root, 'other'), log);
    expect(await other.importFile(file)).toEqual({ ok: true, added: 2, skipped: 0 });
    expect((await other.list()).map(({ id: _id, ...m }) => m)).toEqual((await store.list()).map(({ id: _id, ...m }) => m));
    expect(await store.contents(['0'.repeat(32)])).toBeNull();
  });

  it('客户端存的记在库文件上：改名、重开后还认得；导出不带，导入的文件自己写着也不认', async () => {
    const mine = await store.save(wave);
    const theirs = await store.save({ ...wave, name: 'C', client: true });
    if (!mine.ok || !theirs.ok) throw new Error('save failed');
    await store.update(theirs.motion.id, { name: 'D' });
    expect((await open().list()).map((m) => [m.name, m.client])).toEqual([['D', true], ['挥手', undefined]]);
    const text = (await store.contents([theirs.motion.id]))!;
    expect(text).not.toContain('client');
    const file = join(root, 'claims.allaymotion');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(text), client: true }));
    const other = new MotionStore(join(root, 'other'), log);
    expect(await other.importFile(file)).toEqual({ ok: true, added: 1, skipped: 0 });
    expect((await other.list())[0]).not.toHaveProperty('client');
  });

  it('坏文件：导入时给出原因，库里的跳过但不删', async () => {
    const bad = join(root, 'bad.allaymotion');
    const tries: [string, string][] = [['{', 'invalid'], ['{"kind":"allay-motions","formatVersion":2,"motions":[]}', 'invalid'], [JSON.stringify({ kind: 'allay-motions', formatVersion: 1, motions: [{ ...wave, createdAt: '2026-12-25T00:00:00Z', tracks: { __proto__x: [] } }] }), 'invalid']];
    for (const [text, error] of tries) {
      writeFileSync(bad, text);
      expect(await store.importFile(bad)).toEqual({ ok: false, error });
    }
    expect(await store.importFile(join(root, 'none'))).toEqual({ ok: false, error: 'unreadable' });
    await store.save(wave);
    const broken = join(root, 'motions', `${'a'.repeat(32)}.allaymotion`);
    writeFileSync(broken, 'x');
    expect(await open().list()).toHaveLength(1);
    expect(existsSync(broken)).toBe(true);
    expect(readdirSync(join(root, 'motions')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('从一个工程取出来，放到另一个工程的角色上：工程里不留片段', () => {
    const role = (props: object, size: number) => AnimationDocSchema.parse({ ...newAnimationDoc('C', 'B'), duration: 5, layers: [{ id: 'p', name: 'P', type: 'player', size, props }] });
    const cut = cutClip(role({ rightArmX: { keys: [{ t: 1, v: 0 }, { t: 2, v: -90 }] }, z: { keys: [{ t: 1, v: 0 }, { t: 2, v: 300 }] } }, 100), 'p', { from: 1, to: 2 }, ease);
    if ('error' in cut) throw new Error(cut.error);
    const r = placeClip(role({}, 200), 'p', cut, { at: 0.5, fadeIn: 0, fadeOut: 0 }, ease);
    if ('error' in r) throw new Error(r.error);
    expect(r.doc).not.toHaveProperty('clips');
    expect(r.doc.layers[0]!.props).toMatchObject({ rightArmX: { keys: [{ t: 0.5, v: 0 }, { t: 1.5, v: -90 }] }, z: { keys: [{ t: 0.5, v: 0 }, { t: 1.5, v: 600 }] } });
  });
});

describe('T-ANIM-MLIB 预览的小人', () => {
  it('每个部件的角都落在真正的角色模型上：转角的次序、弯肘弯膝的方向都一致', async () => {
    const tex = { texture: async () => makeDataTexture(64, 64, new Uint8Array(64 * 64 * 4).fill(255)) } as never;
    const handle = await createPlayerHandle(tex, 'x' as never, { bend: true } as never, () => undefined, (async () => null) as never);
    if (!handle) throw new Error('no player model');
    const turn = { rightArm: [-70, 25, 40], leftArm: [30, -15, -50], rightLeg: [-60, 10, 12], leftLeg: [25, 0, -8], head: [20, 35, -10], body: [8, 20, 5] };
    const bends = { rightElbow: 70, leftElbow: 35, rightKnee: 80, leftKnee: 20 };
    const still = (v: number) => [{ t: 0, v }];
    const clip = { length: 1, tracks: { ...Object.fromEntries(Object.entries(turn).flatMap(([k, [x, y, z]]) => [[`${k}X`, still(x!)], [`${k}Y`, still(y!)], [`${k}Z`, still(z!)]])), ...Object.fromEntries(Object.entries(bends).map(([k, v]) => [k, still(v)])) } } as ClipContent;
    handle.setPose({ parts: Object.fromEntries(Object.entries(turn).map(([k, [x, y, z]]) => [k, { x, y, z }])), bends } as never);
    // 真模型按游戏的比例缩小到 0.9375，除回去再比
    const real: InstanceType<typeof THREE.Vector3>[] = [];
    handle.object.updateMatrixWorld(true);
    handle.object.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const p = o.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) real.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).divideScalar(0.9375));
    });
    const { faces } = figureAt(clip, 'human', 0, ease);
    for (const f of faces) for (const q of f.points) {
      const near = Math.min(...real.map((r) => Math.hypot(r.x - q[0], r.y - q[1], r.z - q[2])));
      expect(near, `${f.part} ${q.map((n) => n.toFixed(2)).join(' ')}`).toBeLessThan(0.01);
    }
  });

  it('每个自带动作都画得出来，只画朝着镜头的面', () => {
    for (const [id, clip] of Object.entries(BUILTIN_CLIPS)) for (const kind of ['human', 'animal'] as const) for (const t of [0, clip.length / 2, clip.length]) {
      const { faces, at } = figureAt(clip, kind, t, ease);
      const flat = flatten(faces, at);
      expect(flat.length, id).toBeGreaterThan(faces.length * 0.35);
      expect(flat.length, id).toBeLessThan(faces.length * 0.65);
      expect(flat.flatMap((f) => f.points).flat().every(Number.isFinite)).toBe(true);
    }
  });
});
