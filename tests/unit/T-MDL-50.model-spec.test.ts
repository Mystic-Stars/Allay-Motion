// AI 用方块描述新建、修改模型（docs/model-editor.md 4，T-MDL-50、T-MDL-51）
import { randomUUID } from 'node:crypto';
import { parseBbmodel } from '../../packages/assets/src';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { usePaintSession } from '../../apps/desktop/src/renderer/features/animation/paintSession';
import { keepModels, sweepClientModels } from '../../apps/desktop/src/renderer/features/models/clientModels';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { notify } from '../../apps/desktop/src/renderer/stores/noticeStore';
import { clearHistory, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { boxModelData } from '../../apps/desktop/src/shared/animation/box-model';
import { modelFromSpec, ModelSpecSchema, SPEC_FACES } from '../../apps/desktop/src/shared/animation/model-spec';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction, type LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', async (original) => ({ ...(await original<object>()), notify: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn(), setPaint: vi.fn() } }));

const build = (spec: object) => modelFromSpec(ModelSpecSchema.parse(spec));
const sheetOf = (spec: object) => {
  const out = build(spec);
  if ('issues' in out) throw new Error(JSON.stringify(out.issues));
  return out.sheet;
};

describe('T-MDL-50 描述里的位置、颜色和朝向', () => {
  it('每个面第一行第一个、最后一行最后一个字符落在画面里该在的角上', () => {
    // 宽 4、高 3、深 2：x 10–14，y 20–23，z 30–32
    const sizes = { front: [4, 3], back: [4, 3], left: [2, 3], right: [2, 3], top: [4, 2], bottom: [4, 2] } as const;
    const corners: Record<(typeof SPEC_FACES)[number], [number[], number[]]> = {
      front: [[10, 23, 32], [14, 20, 32]], back: [[14, 23, 30], [10, 20, 30]],
      left: [[10, 23, 30], [10, 20, 32]], right: [[14, 23, 32], [14, 20, 30]],
      top: [[10, 23, 30], [14, 23, 32]], bottom: [[10, 20, 30], [14, 20, 32]],
    };
    for (const name of SPEC_FACES) {
      const [w, h] = sizes[name];
      const rows = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (x + y === 0 ? 'a' : x === w - 1 && y === h - 1 ? 'b' : '.')).join(''));
      const sheet = sheetOf({ palette: { a: '#FF0000', b: '#0000FF80' }, boxes: [{ from: [10, 20, 30], size: [4, 3, 2], color: '#00FF00', faces: { [name]: rows } }] });
      const pixel = (rgba: number[]) => {
        const i = Array.from({ length: sheet.width * sheet.height }, (_, k) => k).filter((k) => rgba.every((v, c) => sheet.pixels[k * 4 + c] === v));
        expect(i, name).toHaveLength(1);
        return [i[0]! % sheet.width, Math.floor(i[0]! / sheet.width)] as const;
      };
      const [part] = boxModelData(sheet).parts;
      // 贴图上的一点在模型的哪里；引擎画的时候绕竖轴转半圈
      const at = (u: number, v: number) => {
        for (const f of part!.faces) {
          const k = f.uv.findIndex((p) => Math.abs(p[0] * sheet.width - u) < 0.02 && Math.abs(p[1] * sheet.height - v) < 0.02);
          const inside = f.uv.every((p) => name === 'left' || name === 'right' ? Math.abs(p[0] * sheet.width - u) <= 2.02 : Math.abs(p[0] * sheet.width - u) <= 4.02);
          if (k >= 0 && inside) hits.push(f.points[k]!.map((p, c) => (p + part!.origin[c]!) * (c === 1 ? 1 : -1) + 0));
        }
      };
      let hits: number[][] = [];
      const [ax, ay] = pixel([255, 0, 0, 255]);
      at(ax, ay);
      expect(hits, `${name} 第一个`).toContainEqual(corners[name][0]);
      hits = [];
      const [bx, by] = pixel([0, 0, 255, 128]);
      at(bx + 1, by + 1);
      expect(hits, `${name} 最后一个`).toContainEqual(corners[name][1]);
    }
  });

  it('转角按画面的方向，默认绕自己的中心', () => {
    const [a, b] = sheetOf({ boxes: [{ from: [0, 0, 0], size: [2, 4, 6], rotation: [10, 20, 30] }, { from: [0, 0, 0], size: [1, 1, 1], origin: [5, 6, 7] }] }).boxes;
    expect(a).toMatchObject({ name: 'box 1', from: [-2, 0, -6], origin: [-1, 2, -3], rotation: [-10, 20, -30] });
    expect(b!.origin).toEqual([-5, 6, -7]);
  });

  it('行列数不对、调色板里没有的字符指出是哪一个面', () => {
    const box = { from: [0, 0, 0], size: [2, 1, 1] };
    expect(build({ palette: { a: '#FFFFFF' }, boxes: [box, { ...box, faces: { front: ['a'], top: ['ax'] } }] })).toEqual({
      issues: [{ path: 'boxes.1.faces.top', message: '"x" is not in the palette' }, { path: 'boxes.1.faces.front', message: 'needs 1 rows of 2 characters' }],
    });
    for (const bad of [{ boxes: [] }, { boxes: [{ ...box, size: [0, 1, 1] }] }, { boxes: [{ ...box, size: [1.5, 1, 1] }] }, { palette: { '.': '#FFFFFF' }, boxes: [box] }]) expect(ModelSpecSchema.safeParse(bad).success).toBe(false);
  });
});

describe('T-MDL-74 半透明盒子的先后', () => {
  it('不透明的在前，半透明的从后往前，写的顺序不影响；都不透明时照写的顺序；问题仍指到写的那一个', () => {
    const box = (name: string, z: number, extra: object) => ({ name, from: [0, 0, z], size: [2, 2, 2], ...extra });
    const palette = { g: '#FF000040', w: '#FFFFFF' };
    const list = [box('near', 8, { color: '#FF000040' }), box('far', -8, { faces: { front: ['gg', 'gw'] } }), box('solid', 0, { color: '#00FF00' }), box('full', 2, { color: '#00FF00FF' })];
    expect(sheetOf({ palette, boxes: list }).boxes.map((b) => b.name)).toEqual(['solid', 'full', 'far', 'near']);
    expect(sheetOf({ boxes: [...list.slice(2)].reverse() }).boxes.map((b) => b.name)).toEqual(['full', 'solid']);
    expect(build({ palette, boxes: [list[0], { ...list[2], faces: { top: ['x'] } }] })).toMatchObject({ issues: [{ path: 'boxes.1.faces.top' }] });
  });
});

describe('T-MDL-51 新建、修改模型图层', () => {
  let connection: string;
  const save = vi.fn();
  const remove = vi.fn(async (_id: string) => true);
  const removeOnQuit = vi.fn(async (_ids: string[]) => undefined);
  const list = vi.fn();
  const project = useProjectStore.getState;
  const layers = () => project().template!.animation!.doc.layers;
  const invoke = (action: LocalAnimationRequest['action']) => dispatch('local.animation', { connection, action }, { source: 'main' });
  const run = (name: string, args: object) => invoke(AnimationAction.parse({ name, args: { revision: project().revision, ...args } }));
  const boxes = [{ from: [-2, 0, -2], size: [4, 6, 4], color: '#AADDFF80' }];
  /** 这几个编号里，现在记着退出时删的。别的用例留下的不管 */
  const onQuit = (...ids: string[]) => ids.filter((x) => (removeOnQuit.mock.lastCall as string[][] | undefined)?.[0]?.includes(x));

  beforeAll(async () => {
    await initI18n('en');
    registerCommand(localAnimationCommand);
  });
  beforeEach(async () => {
    connection = randomUUID();
    let n = 0;
    list.mockReset().mockResolvedValue([]);
    save.mockReset().mockImplementation(async (name: string) => ({ ok: true, model: { id: `${++n}`.repeat(64), name } }));
    vi.stubGlobal('window', { allay: { models: { save, remove, removeOnQuit, list } } });
    useProjectStore.setState(useProjectStore.getInitialState(), true);
    project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc('Props', undefined, { blank: true, duration: 2 })), name: null, handle: null });
    clearHistory();
    expect(await invoke({ grant: z.object({ target: z.string() }).parse(await invoke('describe')).target })).toEqual({ ok: true });
    // 换工程时会清掉上一条用例留下的模型，清完再开始数
    remove.mockClear();
    removeOnQuit.mockClear();
  });
  afterEach(async () => {
    usePaintSession.setState(usePaintSession.getInitialState(), true);
    await invoke('revoke');
    vi.unstubAllGlobals();
  });

  it('各是一步撤销，客户端只看到占位；别的字段照写', async () => {
    expect(await run('create_model', { name: 'Glass', boxes, layer: { id: 'glass', size: 200, props: { rotY: 30 } } })).toMatchObject({ ids: ['glass'] });
    expect(layers()).toMatchObject([{ id: 'glass', name: 'Glass', type: 'model', model: '1'.repeat(64), size: 200, props: { rotY: 30 } }]);
    const [name, bytes] = save.mock.calls[0]! as [string, Uint8Array];
    expect(name).toBe('Glass');
    expect(JSON.parse(new TextDecoder().decode(bytes))).toMatchObject({ meta: { model_format: 'free' }, elements: [{ from: [-2, 0, -2] }] });
    const seen = JSON.stringify(await invoke({ name: 'get_animation', args: {} }));
    expect(seen).toContain('local:media-1');
    expect(seen).not.toContain('1'.repeat(64));

    expect(await run('update_model', { id: 'glass', boxes: [...boxes, ...boxes] })).toHaveProperty('revision');
    expect(layers()).toMatchObject([{ id: 'glass', model: '2'.repeat(64), size: 200, props: { rotY: 30 } }]);
    expect(undoInfo().undo?.labelKey).toBe('anim.history.model');
    undo();
    expect(layers()).toMatchObject([{ model: '1'.repeat(64) }]);
    undo();
    expect(layers()).toHaveLength(0);
  });

  it('旧版本删不掉：提示一次，不反复试，记着退出时再删', async () => {
    vi.mocked(notify).mockClear();
    remove.mockRejectedValueOnce(new Error('internal error'));
    // 没删掉的会一直记着，编号不和别的用例重复
    const id = 'e'.repeat(64);
    save.mockResolvedValueOnce({ ok: true, model: { id, name: 'Stuck' } });
    await run('create_model', { name: 'Stuck', boxes, layer: { id: 'stuck' } });
    await run('update_model', { id: 'stuck', boxes: [...boxes, ...boxes] });
    // 撤销记录清空，换下来的那个没有地方再用到
    clearHistory();
    sweepClientModels();
    await vi.waitFor(() => expect(onQuit(id)).toEqual([id]));
    sweepClientModels();
    expect(remove.mock.calls.filter(([x]) => x === id)).toHaveLength(1);
    expect(vi.mocked(notify).mock.calls).toEqual([['error', expect.stringContaining('removed when you quit')]]);
  });

  it('不成立时动画不动，问题指到字段', async () => {
    const before = project().template;
    expect(await run('create_model', { name: 'A', boxes, revision: project().revision + 1 })).toMatchObject({ error: 'conflict' });
    expect(await run('create_model', { name: 'A', boxes, layer: { model: 'x' } })).toMatchObject({ error: 'invalid', issues: [{ path: 'layer.model' }] });
    expect(await run('create_model', { name: 'A', boxes: [{ ...boxes[0], faces: { front: ['a'] } }] })).toMatchObject({ error: 'invalid', issues: [{ path: 'boxes.0.faces.front' }] });
    expect(await run('update_model', { id: 'nope', boxes })).toMatchObject({ error: 'invalid', issues: [{ path: 'id' }] });
    expect(save).not.toHaveBeenCalled();
    expect(await run('create_model', { name: 'A', boxes, layer: { size: -1 } })).toMatchObject({ error: 'invalid', issues: [{ path: 'layer.size' }] });
    save.mockResolvedValueOnce({ ok: false, error: 'library-full', detail: '' });
    expect(await run('create_model', { name: 'A', boxes })).toEqual({ error: 'failed' });
    // 存的时候用户改了动画
    save.mockImplementationOnce(async () => {
      project().setOutput({ ...project().output, width: 640 });
      return { ok: true, model: { id: '9'.repeat(64) } };
    });
    expect(await run('create_model', { name: 'A', boxes })).toMatchObject({ error: 'conflict' });
    expect(project().template).toBe(before);
    // 存的时候收回了授权
    save.mockImplementationOnce(async () => {
      await invoke('revoke');
      return { ok: true, model: { id: '9'.repeat(64) } };
    });
    expect(await run('create_model', { name: 'A', boxes })).toEqual({ error: 'inactive' });
    expect(await run('create_model', { name: 'A', boxes })).toEqual({ error: 'inactive' });
    expect(project().template).toBe(before);
  });

  it('T-MDL-62 有骨骼的模型：骨骼存进文件，再用骨骼图层做动作；认不出的骨骼指到字段', async () => {
    const bones = [{ name: 'base', origin: [0, 0, 0] }, { name: 'lid', origin: [3, 8, -2], parent: 'base' }];
    const parts = [{ ...boxes[0], bone: 'base' }, { ...boxes[0], bone: 'lid' }];
    expect(await run('create_model', { name: 'Box', bones, boxes: parts, layer: { id: 'box' } })).toMatchObject({ ids: ['box'] });
    const { data } = parseBbmodel(new TextDecoder().decode((save.mock.calls[0]! as [string, Uint8Array])[1]));
    // 引擎画的时候绕竖轴转半圈：x、z 反号
    expect(data.bones).toMatchObject([{ name: 'base', parent: -1 }, { name: 'lid', parent: 0, origin: [-3, 8, 2] }]);
    expect(data.parts.map((p) => p.bone)).toEqual([0, 1]);
    expect(await run('edit_layers', { operations: [
      { op: 'add', layer: { id: 'open', type: 'bone', parent: 'box', bone: 'lid' } },
      { op: 'setKey', id: 'open', prop: 'rotX', t: 0, v: 0 },
      { op: 'setKey', id: 'open', prop: 'rotX', t: 1, v: -110, ease: 'cubicOut' },
    ] })).toMatchObject({ ids: ['open'] });
    expect(layers()[1]).toMatchObject({ type: 'bone', bone: 'lid', props: { rotX: { keys: [{ t: 0, v: 0 }, { t: 1, v: -110 }] } } });
    for (const [spec, path] of [
      [{ boxes: [{ ...boxes[0], bone: 'x' }] }, 'boxes.0.bone'],
      [{ boxes, bones: [{ ...bones[1] }] }, 'bones.0.parent'],
      [{ boxes, bones: [bones[0], bones[0]] }, 'bones.1.name'],
    ] as const) expect(await run('create_model', { name: 'A', ...spec }), path).toMatchObject({ error: 'invalid', issues: [{ path }] });
  });

  it('反复改不堆旧版本：撤销记录还用得到的、最后一版留到退出，换掉的用不到就删；存过文件的、库里本来就有的不动', async () => {
    const id = (n: number) => `${n}`.repeat(64);
    await run('create_model', { name: 'A', boxes, layer: { id: 'a' } });
    await run('update_model', { id: 'a', boxes });
    await run('update_model', { id: 'a', boxes });
    expect(onQuit(id(1), id(2), id(3))).toEqual([id(1), id(2)]);
    expect(remove).not.toHaveBeenCalled();
    // 撤销两步再改：第 2 个没有别处用了；第 3 个没被换掉，客户端还拿着编号，留到退出
    undo();
    undo();
    await run('update_model', { id: 'a', boxes });
    await Promise.resolve();
    expect(remove.mock.calls).toEqual([[id(2)]]);
    expect(onQuit(id(1), id(2), id(3), id(4))).toEqual([id(1), id(3)]);
    // 现在的第 4 个存进了文件；之后换成库里本来就有的第 5 个，再换第 6 个
    keepModels();
    list.mockResolvedValueOnce([{ id: id(5) }]);
    await run('update_model', { id: 'a', boxes });
    await run('update_model', { id: 'a', boxes });
    remove.mockClear();
    project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc('Next', undefined, { blank: true, duration: 2 })), name: null, handle: null });
    clearHistory();
    await Promise.resolve();
    expect(remove.mock.calls).toEqual([[id(1)]]);
    expect(onQuit(id(1), id(3), id(4), id(5), id(6))).toEqual([id(3), id(6)]);
  });

  it('T-MDL-73 只存模型不加图层：动画和撤销记录不动，返回的编号能用在几个图层上；没用到、图层删了都留到退出；没写进去的马上删', async () => {
    const id = (n: number) => `${n}`.repeat(64);
    const before = project();
    const made = z.object({ revision: z.number(), model: z.string() }).strict().parse(await run('create_model', { name: 'Cup', boxes, insert: false }));
    expect(made.revision).toBe(before.revision);
    expect(made.model).toMatch(/^local:/);
    expect(project().template).toBe(before.template);
    expect(undoInfo().undo).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    expect(onQuit(id(1), id(2))).toEqual([id(1)]);
    const add = (name: string) => ({ op: 'add', layer: { id: name, type: 'model', model: made.model } });
    expect(await run('edit_layers', { operations: [add('a'), add('b')] })).toMatchObject({ ids: ['a', 'b'] });
    expect(layers()).toMatchObject([{ model: id(1) }, { model: id(1) }]);
    await Promise.resolve();
    expect(onQuit(id(1))).toEqual([]);
    await run('edit_layers', { operations: [{ op: 'remove', id: 'a' }, { op: 'remove', id: 'b' }] });
    clearHistory();
    expect(await run('create_model', { name: 'A', boxes, layer: { size: -1 } })).toMatchObject({ error: 'invalid' });
    expect(remove.mock.calls).toEqual([[id(2)]]);
    expect(onQuit(id(1), id(2))).toEqual([id(1)]);
    expect(await run('edit_layers', { operations: [add('again')] })).toMatchObject({ ids: ['again'] });
    expect(await run('create_model', { name: 'A', boxes, insert: false, layer: {} })).toMatchObject({ error: 'invalid', issues: [{ path: 'layer' }] });
  });

  it('用户正在界面上改这个模型时不换', async () => {
    await run('create_model', { name: 'A', boxes, layer: { id: 'a' } });
    usePaintSession.setState({ session: { layer: 'a' } as never });
    expect(await run('update_model', { id: 'a', boxes })).toEqual({ error: 'busy' });
    expect(save).toHaveBeenCalledOnce();
  });
});
