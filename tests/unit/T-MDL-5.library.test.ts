// 模型库和“模型”图层的文档格式（docs/model-editor.md，T-MDL-5、T-MDL-6）
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { LocalRefs } from '../../apps/desktop/src/shared/animation/local-refs';
import { AnimationDocSchema, LayerSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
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
    for (const method of ['models:read', 'models:remove', 'models:replace'] as const) {
      expect(IPC_ARGS[method].safeParse([id]).success).toBe(true);
      expect(IPC_ARGS[method].safeParse(['../x']).success).toBe(false);
    }
    expect(IPC_ARGS['models:rename'].safeParse([id, ' ']).success).toBe(false);
  });
});

describe('T-MDL-6 模型图层的文档', () => {
  const id = 'a'.repeat(64);
  const layer = (extra: Record<string, unknown> = {}) => ({ id: 'm', name: 'm', type: 'model', props: {}, ...extra });
  const doc = (layers: unknown[]) => ({ ...newAnimationDoc('m', 'b', { blank: true }), layers });

  it('缺省值、动作和循环；ID 写错、场景里用混合方式、复制器都不收', () => {
    expect(LayerSchema.parse(layer())).toMatchObject({ model: '', size: 80, loop: 'file', speed: 1 });
    expect(AnimationDocSchema.safeParse(doc([layer({ model: id, animation: 'walk', loop: 'hold', speed: 0.5 })])).success).toBe(true);
    for (const bad of [{ model: 'C:/x.bbmodel' }, { model: id.toUpperCase() }, { loop: 'pingpong' }, { speed: -1 }, { code: 'x' }]) expect(LayerSchema.safeParse(layer(bad)).success, JSON.stringify(bad)).toBe(false);
    expect(AnimationDocSchema.safeParse(doc([layer({ repeat: { mode: 'grid', count: 2 } })])).success).toBe(false);
  });

  it('能放进三维场景；场景外每个占一份离屏画面，照样受 8 份的上限管', () => {
    const scene = { id: 's', name: 's', type: 'group', composite: true, scene3d: true, props: {} };
    const many = (parent?: string) => Array.from({ length: 9 }, (_, i) => layer({ id: `m${i}`, ...(parent ? { parent } : {}) }));
    expect(AnimationDocSchema.safeParse(doc([scene, ...many('s')])).success).toBe(true);
    expect(AnimationDocSchema.safeParse(doc(many())).success).toBe(false);
    expect(AnimationDocSchema.safeParse(doc(many().slice(0, 8))).success).toBe(true);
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
