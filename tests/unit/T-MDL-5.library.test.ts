// 模型库和“模型”图层的文档格式（docs/model-editor.md，T-MDL-5、T-MDL-6）
import { mkdtemp, open, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorCode } from '../../apps/desktop/src/main/atomic-write';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { duplicateLayers, groupLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { LocalRefs } from '../../apps/desktop/src/shared/animation/local-refs';
import { AnimationDocSchema, LayerSchema, MAX_LIVE_COMPOSITIONS, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { ImportModelResultSchema, ModelListSchema, type UserModelInfo } from '../../apps/desktop/src/shared/models';
import { referenceModel, robotModel, type BbFile } from './helpers/bbmodel-fixtures';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(process.cwd(), '.mdl-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const save = async (name: string, model: BbFile | string) => {
  const path = join(dir, name);
  await writeFile(path, typeof model === 'string' ? model : JSON.stringify(model));
  return path;
};
const imported = async (store: UserModelStore, path: string): Promise<UserModelInfo> => {
  const r = ImportModelResultSchema.parse(await store.importFile(path));
  if (!('ok' in r) || !r.ok) throw new Error(JSON.stringify(r));
  return r.model;
};

describe('T-MDL-5 模型库', () => {
  it('导入、列出、读回原文件；同一份再导入是同一个；换内容 ID 不变并通知', async () => {
    const changed = vi.fn();
    const store = new UserModelStore(dir, changed);
    const file = await save('robot.bbmodel', robotModel());
    const robot = await imported(store, file);
    expect(robot).toMatchObject({ name: 'robot', bones: 6, faces: 48, issues: [], animations: [{ name: 'walk', length: 1, loop: 'loop' }, { name: 'wave', length: 1.5, loop: 'once' }] });
    expect((await imported(store, await save('copy.bbmodel', robotModel()))).id).toBe(robot.id);
    expect(ModelListSchema.parse(await store.list())).toEqual([robot]);
    expect(JSON.parse(new TextDecoder().decode((await store.read(robot.id))!))).toEqual(robotModel());

    // 说好退出时删的：没退出就还在，再说一次换掉上一次的名单
    const spare = await imported(store, await save('spare.bbmodel', referenceModel()));
    store.removeOnQuit([robot.id]);
    store.removeOnQuit([spare.id]);
    expect(await store.list()).toHaveLength(2);
    await store.close();
    expect(await store.list()).toEqual([robot]);
    const next = await store.replaceFile(robot.id, await save('v2.bbmodel', referenceModel()));
    expect(next).toMatchObject({ ok: true, model: { id: robot.id, name: 'robot', importedAt: robot.importedAt, bones: 2 } });
    expect(JSON.parse(new TextDecoder().decode((await store.read(robot.id))!))).toEqual(referenceModel());
    expect(changed.mock.calls.flat(2)).toEqual([robot.id, spare.id, spare.id, robot.id]);
    // 不留下临时文件夹
    expect(await readdir(join(dir, 'models'))).toEqual([robot.id]);
  });

  it('T-ENG-LAZY-8 换内容的那一刻来读，读到旧的或新的，不会当成没有', async () => {
    const store = new UserModelStore(dir);
    const robot = await imported(store, await save('robot.bbmodel', robotModel()));
    const other = await save('v2.bbmodel', referenceModel());
    const swapping = store.replaceFile(robot.id, other);
    const results: boolean[] = [];
    for (let i = 0; i < 40; i++) {
      const reading = store.read(robot.id);
      await new Promise((resolve) => setTimeout(resolve, 1));
      results.push((await reading) !== null);
    }
    expect(await swapping).toMatchObject({ ok: true });
    expect(results.every(Boolean)).toBe(true);
  });

  it('一边列、一边读，一边连着删：都删得掉', async () => {
    const store = new UserModelStore(dir);
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push((await imported(store, await save(`m${i}.bbmodel`, robotModel({ body: [i, 7, 9] })))).id);
    let busy = true;
    const readers = [() => store.list(), () => Promise.all(ids.map((id) => store.read(id)))].map(async (read) => {
      while (busy) await read();
    });
    for (const id of ids) expect(await store.remove(id)).toBe(true);
    busy = false;
    await Promise.all(readers);
    expect(await readdir(join(dir, 'models'))).toEqual([]);
  });

  // 文件夹里有文件开着时改名会失败，是 Windows 才有的
  it.runIf(process.platform === 'win32')('被别的程序占着：放开了就删掉；一直占着就报错，模型原样', async () => {
    const changed = vi.fn();
    const store = new UserModelStore(dir, changed);
    const robot = await imported(store, await save('robot.bbmodel', robotModel()));
    changed.mockClear();
    const held = await open(join(dir, 'models', robot.id, 'model.bbmodel'), 'r');
    expect(await store.remove(robot.id).then(() => null, errorCode)).toBe('EPERM rename');
    expect(await store.replaceFile(robot.id, await save('v2.bbmodel', referenceModel()))).toMatchObject({ ok: false, error: 'write-failed' });
    expect(changed).not.toHaveBeenCalled();
    expect(await store.list()).toEqual([robot]);
    expect(JSON.parse(new TextDecoder().decode((await store.read(robot.id))!))).toEqual(robotModel());
    expect(await readdir(join(dir, 'models'))).toEqual([robot.id]);
    setTimeout(() => void held.close(), 200);
    expect(await store.remove(robot.id)).toBe(true);
  }, 15_000);

  it('换成坏文件时原来的留着；文件在库里被改坏时当作没有', async () => {
    const store = new UserModelStore(dir);
    const robot = await imported(store, await save('robot.bbmodel', robotModel()));
    expect(await store.replaceFile(robot.id, await save('bad.bbmodel', '{'))).toMatchObject({ ok: false, error: 'not-json' });
    expect(await store.replaceFile('0'.repeat(64), await save('b.bbmodel', robotModel()))).toMatchObject({ ok: false, error: 'not-found' });
    expect(await store.read(robot.id)).not.toBeNull();
    await writeFile(join(dir, 'models', robot.id, 'model.bbmodel'), '{}');
    expect(await store.read(robot.id)).toBeNull();
    expect(await store.remove(robot.id)).toBe(true);
    expect(await store.list()).toEqual([]);
  });

  it('贴图头是好的、像素是坏的，或者解压出来比声明的大得多，都在导入时拒绝', async () => {
    const store = new UserModelStore(dir);
    const model = robotModel();
    const png = Buffer.from((model.textures[1]!.source as string).split(',')[1]!, 'base64');
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
    };
    const withPixels = (data: Buffer) => `data:image/png;base64,${Buffer.concat([png.subarray(0, 33), chunk('IDAT', data), png.subarray(-12)]).toString('base64')}`;
    for (const data of [Buffer.from('junk'), deflateSync(Buffer.alloc(64 * 1024 * 1024))]) {
      model.textures[1]!.source = withPixels(data);
      expect(await store.importFile(await save('eyes.bbmodel', model))).toEqual({ ok: false, error: 'bad-texture', detail: 'eyes.png' });
    }
    expect(await store.list()).toEqual([]);
  });

  it('IPC 只收 ID 和显示名，不收路径', () => {
    const id = 'f'.repeat(64);
    expect(IPC_ARGS['models:import'].safeParse(['x.bbmodel']).success).toBe(false);
    for (const method of ['models:read', 'models:remove'] as const) {
      expect(IPC_ARGS[method].safeParse([id]).success).toBe(true);
      expect(IPC_ARGS[method].safeParse(['../x']).success).toBe(false);
    }
    const request = { id, epoch: 1, revision: 7 };
    const approval = { ...request, ticket: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', scope: 'library' };
    expect(IPC_ARGS['models:previewReplacement'].safeParse([request]).success).toBe(true);
    expect(IPC_ARGS['models:previewReplacement'].safeParse([{ ...request, path: 'other.bbmodel' }]).success).toBe(false);
    expect(IPC_ARGS['models:replace'].safeParse([id]).success).toBe(false);
    expect(IPC_ARGS['models:replace'].safeParse(['../x']).success).toBe(false);
    expect(IPC_ARGS['models:replace'].safeParse([approval]).success).toBe(false);
    expect(IPC_ARGS['models:replace'].safeParse([{ ...approval, confirmShared: true }]).success).toBe(true);
    expect(IPC_ARGS['models:rename'].safeParse([id, ' ']).success).toBe(false);
  });
});

describe('T-MDL-6 模型图层的文档', () => {
  const id = 'a'.repeat(64);
  const layer = (extra: Record<string, unknown> = {}) => ({ id: 'm', name: 'm', type: 'model', props: {}, ...extra });
  const doc = (layers: unknown[]) => ({ ...newAnimationDoc('m', 'b', { blank: true }), layers });

  it('缺省值、动作和循环；ID 写错不收；能用复制器，最多 256 份，不能同时碎裂', () => {
    expect(LayerSchema.parse(layer())).toMatchObject({ model: '', size: 80, loop: 'file', speed: 1 });
    expect(AnimationDocSchema.safeParse(doc([layer({ model: id, animation: 'walk', loop: 'hold', speed: 0.5 })])).success).toBe(true);
    for (const bad of [{ model: 'C:/x.bbmodel' }, { model: id.toUpperCase() }, { loop: 'pingpong' }, { speed: -1 }, { code: 'x' }]) expect(LayerSchema.safeParse(layer(bad)).success, JSON.stringify(bad)).toBe(false);
    const repeated = (repeat: object, extra: object = {}) => AnimationDocSchema.safeParse(doc([layer({ model: id, repeat, ...extra })]));
    expect(repeated({ mode: 'grid', cols: 16, rows: 4, layers: 4, stagger: 0.1 }).data?.layers[0]).toMatchObject({ type: 'model', repeat: { mode: 'grid', cols: 16, rows: 4, layers: 4, stagger: 0.1 } });
    expect(repeated({ mode: 'linear', count: 257 }).success).toBe(false);
    expect(repeated({ mode: 'linear', count: 2 }, { shatter: { at: 1 } }).success).toBe(false);
  });

  it('T-MDL-60 骨骼：只能直接挂在模型上，只有位置、旋转、缩放；跟着模型删和复制，不能成组', () => {
    const bone = (extra: Record<string, unknown> = {}) => ({ id: 'b', name: 'b', type: 'bone', parent: 'm', bone: 'head', props: { rotX: 20 }, ...extra });
    const ok = (layers: unknown[]) => AnimationDocSchema.safeParse(doc(layers)).success;
    const block = { id: 'c', name: 'c', type: 'block', block: 'minecraft:stone', props: {} };
    expect(ok([layer(), bone()])).toBe(true);
    expect(ok([{ id: 's', name: 's', type: 'group', composite: true, scene3d: true, props: {} }, layer({ parent: 's' }), bone()])).toBe(true);
    for (const bad of [bone({ parent: undefined }), bone({ parent: 'c' }), bone({ props: { opacity: 0.5 } }), bone({ repeat: { mode: 'grid' } })]) expect(ok([layer(), block, bad]), JSON.stringify(bad)).toBe(false);
    expect(ok([layer(), bone(), { ...block, parent: 'b' }])).toBe(false);

    const made = AnimationDocSchema.parse(doc([layer(), bone(), { ...block, parent: 'm', links: { rotX: { source: 'b', prop: 'rotX' } } }]));
    const rest = removeLayer(made, 'm')!;
    expect(rest.layers).toMatchObject([{ id: 'c' }]);
    expect(rest.layers[0]).not.toHaveProperty('links');
    expect(AnimationDocSchema.safeParse(rest).success).toBe(true);
    const copy = duplicateLayers(made, ['m'], ' 2')!;
    expect(AnimationDocSchema.safeParse(copy.doc).success).toBe(true);
    expect(copy.doc.layers.filter((l) => l.type === 'bone').map((l) => l.parent)).toEqual(['m', copy.ids[0]]);
    expect(groupLayers(made, ['b'], 'g')).toBeNull();
  });

  it('能放进三维场景；场景外每个占一份离屏画面，照样受上限管', () => {
    const scene = { id: 's', name: 's', type: 'group', composite: true, scene3d: true, props: {} };
    const many = (parent?: string) => Array.from({ length: MAX_LIVE_COMPOSITIONS + 1 }, (_, i) => layer({ id: `m${i}`, ...(parent ? { parent } : {}) }));
    expect(AnimationDocSchema.safeParse(doc([scene, ...many('s')])).success).toBe(true);
    expect(AnimationDocSchema.safeParse(doc(many())).success).toBe(false);
    expect(AnimationDocSchema.safeParse(doc(many().slice(1))).success).toBe(true);
  });

  it('交给外部客户端时模型的 ID 换成占位，写回时换回来；客户端不能自己指定', () => {
    const refs = new LocalRefs();
    const l = LayerSchema.parse(layer({ model: id, animation: 'walk' }));
    const hidden = refs.hide(l, LayerSchema);
    expect(JSON.stringify(hidden)).not.toContain(id);
    expect(refs.restore(hidden, LayerSchema)).toEqual({ value: l, issues: [] });
    expect(new LocalRefs().restore(l, LayerSchema).issues).toHaveLength(1);
  });
});
