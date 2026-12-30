// T-ARC-10：画到一半的像素、模型和编辑中的结构没有进工程，单独验证中断与恢复。
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorDraftStore } from '../../apps/desktop/src/main/editor-drafts';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { EDITOR_DRAFT_DAYS, EditorDraftSchema, MAX_EDITOR_DRAFTS, type DraftInfo, type EditorDraft, type PaintDraft, type StructureDraft } from '../../apps/desktop/src/shared/editor-drafts';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { trackDraft } from '../../apps/desktop/src/renderer/features/drafts/tracker';
import { emptyInventory, toSavedInventory } from '../../apps/desktop/src/renderer/features/structure-editor/inventory';

function structure(): StructureDraft {
  const inventory = toSavedInventory(emptyInventory(), 'survival');
  inventory.hotbar[0] = { id: 'test:stone', count: 3 };
  return {
    kind: 'structure',
    data: {
      name: '小楼', size: [3, 1, 1], palette: ['minecraft:air', 'test:stone'],
      blocks: new Uint16Array([8, 0, 1, 0, 9]).subarray(1, 4), order: new Uint32Array([0, 9, 0]),
      biomes: { offset: [0, 0, 0], palette: ['minecraft:plains'], cells: Uint8Array.of(1) },
      dataVersion: 4790, inventory,
    },
  };
}
function skin(): PaintDraft {
  return {
    kind: 'skin', name: 'Player', project: 'user.a.animation', layer: 'player-1', time: 1, target: 'a'.repeat(64),
    images: [{ id: 'skin', width: 64, height: 64, pixels: new Uint8Array(64 * 64 * 4).fill(54) }],
    model: null, shape: false, tool: 'brush', color: '#AACCEE', size: 1, active: 'skin', outer: false, showOuter: true, yaw: 0, pitch: 0, selected: 0, bone: -1,
  };
}

describe('T-ARC-10 编辑草稿的文件生命周期', () => {
  let root: string;
  let now: number;
  const dir = () => join(root, 'editor-drafts');
  const path = (id: string) => join(dir(), id + '.draft');
  const boot = () => new EditorDraftStore(root, createLogger(null, false), () => now);
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'allay-editor-drafts-'));
    now = Date.now();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('重启后两种编辑各自可找回；保留完整边界、步号、物品栏和像素，不混入素材库', async () => {
    const first = boot();
    const s = (await first.write(structure()))!;
    const p = (await first.write(skin()))!;
    expect(await first.list()).toEqual([]);
    expect(await first.discard(s.id)).toBe(false);
    expect(await first.read(s.id)).toBeNull();
    expect(readdirSync(root)).toEqual(['editor-drafts']);
    expect(readdirSync(dir())).toHaveLength(2);
    await first.close(true);
    const next = boot();
    expect(await next.list()).toEqual(expect.arrayContaining([s, p]));
    expect(await next.read(s.id)).toEqual(structure());
    expect(await next.read(p.id)).toEqual(skin());
    expect(await next.list()).toHaveLength(2);
    expect(await next.resume(p.id)).toBe(true);
    expect(await next.list()).toEqual([s]);
    const updated = await next.write({ ...skin(), color: '#000000' });
    expect(updated?.id).toBe(p.id);
    await next.close(false);
    expect(await boot().list()).toEqual([s]);
    expect(await next.write(skin())).toBeNull();
    expect(await boot().discard(s.id)).toBe(true);
    expect(await boot().list()).toEqual([]);
  });

  it('页面重新载入时上一次的文件不会被后续同种编辑覆盖；清除只删除当前会话', async () => {
    const store = boot();
    const a = (await store.write(skin()))!;
    await store.rotate();
    const b = (await store.write(skin()))!;
    expect(a.id).not.toBe(b.id);
    expect(await store.resume(a.id)).toBe(false);
    await store.clear('paint');
    expect(await store.list()).toEqual([a]);
    expect(await store.resume(a.id)).toBe(true);
    await store.clear('paint');
    expect(await store.list()).toEqual([]);
  });

  it('标题、正文损坏或截断的文件可单独丢弃；其它草稿仍可恢复', async () => {
    const store = boot();
    const a = (await store.write(skin()))!;
    await store.rotate();
    const b = (await store.write(structure()))!;
    const c = (await store.write(skin()))!;
    await store.rotate();
    const bad = readFileSync(path(a.id));
    bad[bad.length - 1] = 0;
    writeFileSync(path(a.id), bad);
    writeFileSync(path(b.id), 'bad');
    expect(await store.read(a.id)).toBeNull();
    expect(await store.read(b.id)).toBeNull();
    expect(await store.list()).toContainEqual(expect.objectContaining({ kind: 'unreadable', id: b.id }));
    await store.discard(a.id);
    await store.discard(b.id);
    expect(await store.read(c.id)).toEqual(skin());
  });

  it('写不了时报告失败，不挤掉待决定的副本；到期后清理并能再次写入', async () => {
    const store = boot();
    for (let i = 0; i < MAX_EDITOR_DRAFTS; i++) {
      expect(await store.write(structure())).not.toBeNull();
      await store.rotate();
    }
    expect(await store.write(skin())).toBeNull();
    expect(await store.list()).toHaveLength(MAX_EDITOR_DRAFTS);
    const id = (await store.list())[0]!.id;
    now += EDITOR_DRAFT_DAYS * 86_400_000;
    expect(await store.read(id)).toBeNull();
    expect(await store.list()).toEqual([]);
    expect(readdirSync(dir())).toEqual([]);
    expect(await store.write(skin())).not.toBeNull();
  });

  it('目录写失败不会破坏后续队列；首次轮换只删除命名匹配的临时文件', async () => {
    const store = boot();
    writeFileSync(dir(), 'x');
    expect(await store.write(skin())).toBeNull();
    rmSync(dir());
    mkdirSync(dir());
    writeFileSync(join(dir(), '3f2504e0-4f89-41d3-9a0c-0305e82c3301.tmp'), 'draft');
    writeFileSync(join(dir(), 'keep.tmp'), 'x');
    await store.rotate();
    expect(readdirSync(dir())).toEqual(['keep.tmp']);
    const a = store.write(skin());
    const b = store.clear('paint');
    await Promise.all([a, b]);
    expect(readdirSync(dir())).toEqual(['keep.tmp']);
  });
});

it('T-ARC-6 编辑器草稿 IPC 不收路径、覆盖标记、无效数组、错误形状或额外参数', () => {
  const s = structure().data;
  const p = skin();
  const valid = (draft: unknown) => IPC_ARGS['editorDrafts:write'].safeParse([draft]).success;
  expect(valid(structure())).toBe(true);
  expect(valid(p)).toBe(true);
  for (const patch of [{ draft: true }, { replaces: 'user:' + '0'.repeat(32) }, { blocks: new Uint16Array([0, 99, 0]) }, { order: null }, { inventory: {} }, { size: [9, 9, 9] }]) {
    expect(valid({ kind: 'structure', data: { ...s, ...patch } })).toBe(false);
  }
  for (const patch of [{ model: new Uint8Array([1]) }, { images: [] }, { yaw: 999 }, { shape: true }, { tool: 'add' }, { layer: '../x' }, { path: 'x' }, { images: [{ ...p.images[0], pixels: new Uint8Array(2) }] }]) {
    expect(valid({ ...p, ...patch })).toBe(false);
  }
  for (const k of ['editorDrafts:read', 'editorDrafts:resume', 'editorDrafts:discard', 'editorDrafts:clear', 'editorDrafts:list'] as const) {
    expect(IPC_ARGS[k].safeParse(['../x']).success).toBe(false);
  }
  expect(IPC_ARGS['editorDrafts:write'].safeParse([p, null]).success).toBe(false);
  expect(EditorDraftSchema.safeParse({ ...p, kind: 'textures', images: [{ ...p.images[0], id: 'test:item/stone' }] }).success).toBe(true);
});

describe('T-ARC-10 草稿节流和写失败', () => {
  const info: DraftInfo = { kind: 'skin', name: 'player', id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', savedAt: new Date().toISOString(), expiresAt: new Date().toISOString() };
  function setup(capture: () => EditorDraft | Promise<EditorDraft> = skin) {
    const write = vi.fn(async (_draft: EditorDraft): Promise<DraftInfo | null> => info);
    const clear = vi.fn(async () => undefined);
    const publish = vi.fn();
    const failed = vi.fn();
    const tracker = trackDraft('paint', { write, clear, resume: async () => true }, capture, publish, failed);
    return { tracker, write, clear, publish, failed };
  }
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it('停手 2 秒和连续编辑 15 秒都会写入，正常结束清掉当前副本', async () => {
    const { tracker, write, clear } = setup();
    tracker.changed(true);
    await vi.advanceTimersByTimeAsync(1999);
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(1);
    for (let n = 0; n < 15; n++) {
      tracker.changed(true);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(write).toHaveBeenCalledTimes(2);
    tracker.changed(false);
    expect(clear).toHaveBeenCalledWith('paint');
  });
  it('写失败提示并自动重试；稍后恢复不会留下重复副本', async () => {
    const { tracker, write, failed, publish } = setup();
    write.mockResolvedValueOnce(null);
    tracker.changed(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(failed).toHaveBeenCalledWith(false);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'failed' }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(write).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'saved' }));
    tracker.changed(true);
    await tracker.resume(info);
    await vi.advanceTimersByTimeAsync(5000);
    expect(write).toHaveBeenCalledTimes(2);
  });
  it('算指纹期间已放弃时，迟到的快照不得回写', async () => {
    let finish!: (draft: EditorDraft) => void;
    const waiting = new Promise<EditorDraft>((resolve) => { finish = resolve; });
    const { tracker, write } = setup(() => waiting);
    tracker.changed(true);
    await vi.advanceTimersByTimeAsync(2000);
    tracker.changed(false);
    finish(skin());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(write).not.toHaveBeenCalled();
  });
});
