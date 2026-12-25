// T-ANIM-MLIB：外部客户端只碰得到它自己存的动作，用户的和不存在的回答一样（docs/animation-editor.md 6.22.1）。
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { MotionStore } from '../../apps/desktop/src/main/motion-store';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { useMotionLibrary } from '../../apps/desktop/src/renderer/features/animation/motionLibrary';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction, AnimationResult, type LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';
import { log } from './helpers/template-fixtures';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn() } }));

const NONE = '0'.repeat(32);
const wave = { name: 'Private wave', category: 'Client work', length: 1, tracks: { rightArmZ: [{ t: 0, v: 0 }, { t: 1, v: 120 }] } };

describe('T-ANIM-MLIB 外部客户端', () => {
  let root: string;
  let store: MotionStore;
  let connection: string;
  let mine: string;
  const project = useProjectStore.getState;
  const invoke = (action: LocalAnimationRequest['action']) => dispatch('local.animation', { connection, action }, { source: 'main' });
  const run = async (name: string, args: object = {}) => AnimationResult.parse(await invoke(AnimationAction.parse({ name, args })));
  const save = async (name: string) => z.object({ motion: z.string() }).parse(await run('save_motion', { layer: 'p', name })).motion;
  const place = (op: string, clip: string) => run('edit_layers', { revision: project().revision, operations: [{ op, id: 'p', clip, at: 2 }] });
  /** 应用刚打开：渲染进程里还没有动作库 */
  const forget = () => useMotionLibrary.setState({ list: [], loaded: false });

  beforeAll(async () => {
    await initI18n('en');
    registerCommand(localAnimationCommand);
  });
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'allay-motions-'));
    store = new MotionStore(root, log);
    vi.stubGlobal('window', { allay: { motions: { list: () => store.list(), save: (m: never) => store.save(m), update: (id: string, p: object) => store.update(id, p) } } });
    forget();
    const saved = await store.save(wave);
    if (!saved.ok) throw new Error('save failed');
    mine = saved.motion.id;
    connection = randomUUID();
    useProjectStore.setState(useProjectStore.getInitialState(), true);
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('C', 'B'), duration: 5, layers: [{ id: 'p', name: 'P', type: 'player', size: 100, props: { headX: { keys: [{ t: 0, v: 0 }, { t: 1, v: 20 }] } } }] });
    project().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
    clearHistory();
    expect(await invoke({ grant: z.object({ target: z.string() }).parse(await invoke('describe')).target })).toEqual({ ok: true });
  });
  afterEach(async () => {
    await invoke('revoke');
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('只列它自己存的，按名字、分类也找不到用户的', async () => {
    expect(await run('list_motions')).toEqual({ motions: [] });
    const nod = await save('Nod');
    expect(await run('list_motions')).toMatchObject({ motions: [{ motion: nod, name: 'Nod' }] });
    expect(await run('list_motions', { query: 'wave' })).toEqual({ motions: [] });
    expect(await run('list_motions', { category: wave.category })).toEqual({ motions: [] });
    expect(useMotionLibrary.getState().list.map((m) => m.name).sort()).toEqual(['Nod', 'Private wave']);
  });

  it('用户的改不了、放不上，回答和不存在的编号一字不差；动画和库都没变', async () => {
    const before = project().template;
    forget();
    const denied = await run('update_motion', { motion: mine, name: 'Mine now' });
    expect(denied).toMatchObject({ error: 'invalid', issues: [{ path: 'motion' }] });
    expect(await run('update_motion', { motion: NONE, name: 'Mine now' })).toEqual(denied);
    for (const op of ['placeClip', 'addOverlay']) {
      const r = await place(op, mine);
      expect(r, op).toMatchObject({ error: 'invalid', issues: [{ path: 'operations.0.clip' }] });
      expect(await place(op, NONE), op).toEqual(r);
    }
    expect(project().template).toBe(before);
    expect((await store.list()).map((m) => m.name)).toEqual(['Private wave']);
  });

  it('自己存的能改名、能放、能叠；应用重开后、用户改过名后也一样', async () => {
    const nod = await save('Nod');
    expect(await run('update_motion', { motion: nod, name: 'Yes' })).toMatchObject({ motion: nod, name: 'Yes' });
    await store.update(nod, { name: 'Renamed by user' });
    store = new MotionStore(root, log);
    for (const op of ['placeClip', 'addOverlay']) {
      forget();
      expect(await place(op, nod), op).toHaveProperty('revision');
    }
    expect(await run('list_motions')).toMatchObject({ motions: [{ motion: nod, name: 'Renamed by user' }] });
  });
});
