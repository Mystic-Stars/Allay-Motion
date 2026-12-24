// T-MCP-SKIN：外部客户端画玩家皮肤（docs/code-editing-and-mcp-plan.md 第 10 节）。皮肤都是自己拼的颜色。
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { UserSkinStore } from '../../apps/desktop/src/main/resources/skins';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { encodePng } from '../../apps/desktop/src/renderer/features/cover/png';
import { keepSkins } from '../../apps/desktop/src/renderer/features/skins/clientSkins';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { CreateSkinArgs, pixelsFromSpec, type SkinModel } from '../../apps/desktop/src/shared/animation/skin-spec';
import { AnimationAction, AnimationResult, type LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';
import { normalizeSkin } from '../../packages/engine/src/player-model';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn(), setPaint: vi.fn() } }));

const rows = (key = 'a') => Array.from({ length: 64 }, () => key.repeat(64));
const at = (list: string[], x: number, y: number, key: string) => list.map((r, i) => (i === y ? r.slice(0, x) + key + r.slice(x + 1) : r));
const palette = { a: '#102030', b: '#FF000080', '界': '#00FF00' };
const draw = (pixels: string[], model: SkinModel = 'wide') => pixelsFromSpec({ palette, pixels }, model);

describe('T-MCP-SKIN-1 字符落到像素上', () => {
  it('第一行在顶部，颜色、透明度照写；外层能透明', () => {
    const out = draw(at(at(at(rows(), 8, 8, '界'), 40, 8, 'b'), 41, 8, '.'));
    if ('issues' in out) throw new Error(JSON.stringify(out.issues));
    const px = (x: number, y: number) => [...out.pixels.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4)];
    expect([px(0, 0), px(8, 8), px(40, 8), px(41, 8)]).toEqual([[16, 32, 48, 255], [0, 255, 0, 255], [255, 0, 0, 128], [0, 0, 0, 0]]);
    // 引擎整理皮肤时不改动看得见的像素
    expect([...normalizeSkin(64, 64, out.pixels)!]).toEqual([...out.pixels]);
  });

  it('行数、字数、颜色、本体透明：说清楚哪一行、哪一列', () => {
    expect(draw(rows().slice(1))).toMatchObject({ issues: [{ path: 'pixels', message: 'needs 64 rows, got 63' }] });
    const bad = at(rows(), 5, 9, 'x');
    bad[20] = 'a';
    expect(draw(bad)).toEqual({ issues: [{ path: 'pixels.9', message: '"x" at column 5 is not in the palette' }, { path: 'pixels.20', message: 'needs 64 characters, got 1' }] });
    expect(draw(at(rows(), 22, 25, 'b'))).toMatchObject({ issues: [{ path: 'pixels.25', message: expect.stringContaining('column 22 is on the body') }] });
    // 头上边两个角用不到；细手臂少一列
    expect(draw(at(rows(), 0, 0, '.'))).toHaveProperty('pixels');
    expect(draw(at(rows(), 55, 30, '.'))).toHaveProperty('issues');
    expect(draw(at(rows(), 55, 30, '.'), 'slim')).toHaveProperty('pixels');
    for (const extra of [{ palette: { ab: '#000000' } }, { palette: { '.': '#000000' } }, { palette: { a: 'red' } }, { model: 'fat' }, { name: '' }, { path: 'x' }, { pixels: [...rows(), 'a'] },
      { palette: Object.fromEntries(Array.from({ length: 257 }, (_, i) => [String.fromCodePoint(0x4e00 + i), '#000000'])) }]) expect(CreateSkinArgs.safeParse({ name: 'A', palette, pixels: rows(), ...extra }).success, JSON.stringify(extra).slice(0, 40)).toBe(false);
  });
});

describe('T-MCP-SKIN-2 新建、重画', () => {
  let dir: string;
  let store: UserSkinStore;
  let connection: string;
  const project = useProjectStore.getState;
  const layers = () => project().template!.animation!.doc.layers;
  const invoke = async (action: LocalAnimationRequest['action']) => AnimationResult.parse(await dispatch('local.animation', { connection, action }, { source: 'main' }));
  const run = (name: string, args: object) => invoke(AnimationAction.parse({ name, args }));
  const Made = z.object({ skin: z.object({ source: z.literal('user'), id: z.string(), model: z.string() }) });
  const create = async (name: string, color: string, more: object = {}) => Made.parse(await run('create_skin', { name, palette: { a: color }, pixels: rows(), ...more })).skin;
  const update = (skin: string, color: string, more: object = {}) => run('update_skin', { revision: project().revision, skin, palette: { a: color }, pixels: rows(), ...more });
  const wear = (id: string, skin: object) => run('edit_layers', { revision: project().revision, operations: [{ op: 'add', layer: { id, type: 'player', skin } }] });
  const names = async () => (await store.list()).map((s) => s.name).sort();
  const settled = () => new Promise((done) => setTimeout(done, 50));
  const open = (name: string) => {
    project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc(name, undefined, { blank: true, duration: 2 })), name: null, handle: null });
    clearHistory();
  };
  const grant = async () => expect(await invoke({ grant: z.object({ target: z.string() }).parse(await invoke('describe')).target })).toEqual({ ok: true });

  beforeAll(async () => {
    await initI18n('en');
    registerCommand(localAnimationCommand);
  });
  beforeEach(async () => {
    dir = mkdtempSync(join(process.cwd(), '.mcp-skin-'));
    store = new UserSkinStore(dir);
    connection = randomUUID();
    vi.stubGlobal('window', { allay: { skins: {
      save: (name: string, png: Uint8Array) => store.save(name, png), list: () => store.list(), remove: (id: string) => store.remove(id),
      removeOnQuit: async (ids: string[]) => store.removeOnQuit(ids), onChanged: () => () => undefined,
    } } });
    useProjectStore.setState(useProjectStore.getInitialState(), true);
    open('Skins');
    await grant();
  });
  afterEach(async () => {
    await invoke('revoke');
    open('Empty');
    await settled();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  it('返回值直接能穿；重画时穿着它的都换，手臂各自保持，一步撤销；客户端看不到真编号', async () => {
    const skin = await create('Hero', '#111111');
    expect(skin).toMatchObject({ model: 'wide', id: expect.stringMatching(/^local:media-\d+$/) });
    await wear('p', skin);
    await wear('q', { ...skin, model: 'slim' });
    await wear('r', { source: 'default', model: 'wide' });
    const before = layers();
    const after = Made.parse(await update(skin.id, '#222222'));
    const [now] = await store.list();
    expect(layers()).toMatchObject([{ skin: { id: now!.id, model: 'wide' } }, { skin: { id: now!.id, model: 'slim' } }, { skin: { source: 'default' } }]);
    expect(now!.name).toBe('Hero');
    expect(undoInfo().undo?.labelKey).toBe('anim.history.skin');
    expect(JSON.stringify([after, await run('get_animation', {})])).not.toMatch(/[0-9a-f]{64}/);
    undo();
    expect(layers()).toEqual(before);
    // 换手臂粗细时一起换
    await update(skin.id, '#333333', { model: 'slim', name: 'Hero 2' });
    expect(layers()).toMatchObject([{ skin: { model: 'slim' } }, { skin: { model: 'slim' } }, {}]);
    expect(await names()).toContain('Hero 2');
  });

  it('用户的皮肤：不能改，画得一模一样也不算客户端的，一直留着', async () => {
    const mine = await store.save('Mine', await encodePng(new Uint8Array(64 * 64 * 4).map((_, i) => (i % 4 === 3 ? 255 : 0x44)), 64, 64));
    if (!('ok' in mine) || !mine.ok) throw new Error('save');
    project().reset({ template: sourceFromDoc(draftRef(), { ...newAnimationDoc('Own', undefined, { blank: true, duration: 2 }), layers: [{ id: 'p', name: 'p', type: 'player', size: 100, action: 'still', speed: 1, props: {}, skin: { source: 'user', id: mine.skin.id, model: 'wide' } }] as never }), name: null, handle: null });
    connection = randomUUID();
    await grant();
    const read = JSON.stringify(await run('get_animation', {}));
    const seen = /local:media-\d+/.exec(read)![0];
    expect(read).not.toContain('Mine');
    expect(await update(seen, '#555555')).toMatchObject({ error: 'invalid', issues: [{ path: 'skin' }] });
    expect(await update(mine.skin.id, '#555555')).toMatchObject({ error: 'invalid', issues: [{ path: 'skin' }] });
    const same = await create('Copy', '#444444');
    expect(await update(same.id, '#555555')).toMatchObject({ error: 'invalid', issues: [{ path: 'skin' }] });
    expect(await names()).toEqual(['Mine']);
  });

  it('不成立时什么都不留下：格式、修订号、存的时候收回授权', async () => {
    const skin = await create('A', '#111111');
    expect(await run('create_skin', { name: 'B', palette: { a: '#000000' }, pixels: at(rows(), 3, 40, '?') })).toMatchObject({ error: 'invalid', issues: [{ path: 'pixels.40' }] });
    expect(await update(skin.id, '#222222', { revision: project().revision + 1 })).toMatchObject({ error: 'conflict' });
    const pending = run('create_skin', { name: 'C', palette: { a: '#333333' }, pixels: rows() });
    await invoke('revoke');
    expect(await pending).toEqual({ error: 'inactive' });
    await settled();
    expect(await names()).toEqual(['A']);
    expect(await run('create_skin', { name: 'D', palette: { a: '#000000' }, pixels: rows() })).toEqual({ error: 'inactive' });
  });

  it('换下来的旧版本：没人用就删，撤销里还有的退出时删，存进过文件的留着', async () => {
    const loose = await create('Loose', '#111111');
    const next = Made.parse(await update(loose.id, '#222222', { name: 'Loose 2' })).skin;
    await settled();
    expect(await names()).toEqual(['Loose 2']);
    await wear('p', next);
    const third = Made.parse(await update(next.id, '#333333', { name: 'Loose 3' })).skin;
    await settled();
    expect(await names()).toEqual(['Loose 2', 'Loose 3']);
    keepSkins();
    await update(third.id, '#444444', { name: 'Loose 4' });
    await settled();
    await store.close();
    expect(await names()).toEqual(['Loose 3', 'Loose 4']);
  });
});
