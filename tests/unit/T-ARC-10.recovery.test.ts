import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { RecoveryStore } from '../../apps/desktop/src/main/project/recovery';
import { ProjectService } from '../../apps/desktop/src/main/project/service';
import { CodeSync } from '../../apps/desktop/src/renderer/features/animation/codeText';
import { draftRef, setAnimationText, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { flushRecovery, RECOVERY_IDLE_MS, RECOVERY_MAX_MS, startRecovery } from '../../apps/desktop/src/renderer/features/project/recovery';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { RecoveryInfoSchema, RecoveryListSchema, type ProjectData } from '../../apps/desktop/src/shared/project';

// T-ARC-10 崩溃恢复（docs/decisions.md“关窗口不丢工作”）

const log = { info() {}, warn() {}, error() {} } as unknown as ConstructorParameters<typeof RecoveryStore>[1];
const data = (params: ProjectData['params']): ProjectData => ({
  name: 'demo',
  template: { id: 'allay.builtin.block-wipe', version: '1.0.0' },
  params,
  output: { width: 1920, height: 1080, fps: 60 },
  export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180, key: '#00FF00' },
  preview: { background: 'checker' },
  resourceHint: [],
});

describe('T-ARC-10 恢复文件', () => {
  let dir: string;
  const files = () => (existsSync(join(dir, 'recovery')) ? readdirSync(join(dir, 'recovery')).sort() : []);
  /** 相当于启动一次应用 */
  const boot = async () => {
    const recovery = new RecoveryStore(dir, log);
    await recovery.rotate();
    const grants = new FileGrants();
    return { recovery, grants, svc: new ProjectService({ userDataDir: dir, appVersion: '0.1.0', grants, log, recovery }) };
  };
  const latest = async (svc: ProjectService) => RecoveryInfoSchema.parse(await svc.recoveryInfo()).id;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'allay-recovery-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('没正常退出：下次启动找得回来，本机图片也在；丢弃之后不再问', async () => {
    const image = join(dir, 'logo.png');
    writeFileSync(image, 'x');
    const a = await boot();
    await a.svc.writeRecovery(null, data({ cols: 20, logo: `file:${a.grants.grant(image)}` }));
    const b = await boot();
    expect(await b.svc.recoveryInfo()).toMatchObject({ name: 'demo' });
    const id = await latest(b.svc);
    const r = await b.svc.restoreRecovery(id);
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ handle: null, name: null, missingFiles: [], data: { params: { cols: 20 } } });
    expect(b.grants.resolve(String(r.data.params.logo).slice(5))).toBe(image);
    // 读出来不等于删掉：界面接住之后才删
    expect(await b.svc.recoveryInfo()).not.toBeNull();
    expect(await b.svc.discardRecovery(id)).toBe(true);
    expect(await b.svc.recoveryInfo()).toBeNull();
    expect(files()).toEqual([]);
  });

  it('存过的工程：恢复后仍对着原文件；原文件不在了就要重新选位置', async () => {
    const file = join(dir, 'mine.allay');
    const a = await boot();
    const saved = await a.svc.saveTo(file, data({ cols: 5 }));
    if (saved.canceled || !saved.ok) throw new Error('save failed');
    await a.svc.writeRecovery(saved.handle, data({ cols: 6 }));
    const b = await boot();
    const id = await latest(b.svc);
    const r = await b.svc.restoreRecovery(id);
    if (!r.ok) throw new Error(r.error);
    expect(r.name).toBe('mine');
    expect(b.svc.pathOf(r.handle!)).toBe(file);
    expect(JSON.parse(readFileSync(file, 'utf8')).params).toEqual({ cols: 5 });
    rmSync(file);
    expect(await b.svc.restoreRecovery(id)).toMatchObject({ ok: true, name: 'mine', handle: null });
  });

  it('正常退出清掉副本，迟到的写入不算数；强制关闭留着', async () => {
    const a = await boot();
    await a.svc.writeRecovery(null, data({ cols: 20 }));
    await a.recovery.close(false);
    await a.svc.writeRecovery(null, data({ cols: 21 }));
    expect(files()).toEqual([]);
    const b = await boot();
    await b.svc.writeRecovery(null, data({ cols: 22 }));
    await b.recovery.close(true);
    expect(await (await boot()).svc.recoveryInfo()).not.toBeNull();
  });

  it('T-ARC-10 新副本写不进去时返回失败，恢复点仍在，下次仍能恢复', async () => {
    const a = await boot();
    await a.svc.writeRecovery(null, data({ cols: 13 }));
    const b = await boot();
    // 用同名目录模拟不能替换目标，避免依赖权限或真的填满磁盘。
    const target = join(dir, 'recovery', 'current.json');
    mkdirSync(target);
    await expect(b.svc.writeRecovery(null, data({ cols: 27 }))).rejects.toThrow('recovery-write-failed');
    rmSync(target, { recursive: true });
    const { svc } = await boot();
    expect(await svc.restoreRecovery(await latest(svc))).toMatchObject({ ok: true, data: { params: { cols: 13 } } });
  });

  it('还没回答要不要恢复时：新的改动、正常退出都不碰上次那份', async () => {
    const a = await boot();
    await a.svc.writeRecovery(null, data({ cols: 20 }));
    const b = await boot();
    await b.svc.writeRecovery(null, data({ cols: 30 }));
    expect(files()).toEqual(['current.json', 'previous.json']);
    await b.recovery.close(false);
    const { svc } = await boot();
    const r = await svc.restoreRecovery(await latest(svc));
    expect(r).toMatchObject({ ok: true, data: { params: { cols: 20 } } });
  });

  it('坏文件、写到一半的临时文件：当作没有，不报错', async () => {
    mkdirSync(join(dir, 'recovery'));
    writeFileSync(join(dir, 'recovery', 'current.json'), '{"formatVersion":1,"savedAt":');
    writeFileSync(join(dir, 'recovery', '.0123.tmp'), '{');
    const a = await boot();
    expect(await a.svc.recoveryInfo()).toBeNull();
    expect(await a.svc.restoreRecovery(crypto.randomUUID())).toMatchObject({ ok: false });
    writeFileSync(join(dir, 'recovery', 'previous.json'), JSON.stringify({ formatVersion: 1, savedAt: new Date().toISOString(), path: null, project: { formatVersion: 1 } }));
    expect(await a.svc.recoveryInfo()).toBeNull();
  });

  it('T-ARC-10 上次暂不恢复，又连续崩溃时保留最近三份，损坏的当前副本不挤掉旧稿', async () => {
    for (const cols of [16, 17, 18, 19]) {
      const current = await boot();
      await current.svc.writeRecovery(null, data({ cols }));
    }
    await boot();
    writeFileSync(join(dir, 'recovery', 'current.json'), '{');
    const { svc } = await boot();
    for (const cols of [19, 18, 17]) {
      const id = await latest(svc);
      expect(await svc.restoreRecovery(id)).toMatchObject({ ok: true, data: { params: { cols } } });
      expect(await svc.discardRecovery(id)).toBe(true);
    }
    expect(await svc.recoveryInfo()).toBeNull();
  });

  it('T-ARC-10 三份同名记录中直接取中间一份，清理时不触碰两侧，重复请求不退回最新一份', async () => {
    const file = join(dir, 'private', 'demo.allay');
    for (const cols of [13, 17, 21]) {
      const { recovery } = await boot();
      await recovery.write(file, { ...data({ cols }), formatVersion: 1 });
    }
    const { svc } = await boot();
    const list = await svc.recoveryList();
    expect(list).toHaveLength(3);
    expect(list.map((v) => v.name)).toEqual(['demo', 'demo', 'demo']);
    expect(new Set(list.map((v) => v.id)).size).toBe(3);
    expect(await svc.recoveryInfo()).toEqual(list[0]);
    expect(await svc.recoveryList()).toEqual(list);
    expect(JSON.stringify(list)).not.toContain('private');
    for (const item of list) expect(Object.keys(item).sort()).toEqual(['id', 'kind', 'name', 'savedAt']);
    const id = list[1]!.id;
    expect(await svc.restoreRecovery(id)).toMatchObject({ ok: true, data: { params: { cols: 17 } } });
    expect(await svc.recoveryList()).toEqual(list);
    expect(await svc.discardRecovery(id)).toBe(true);
    expect(await svc.discardRecovery(id)).toBe(false);
    expect(await svc.restoreRecovery(id)).toEqual({ ok: false, error: 'missing' });
    expect(await svc.recoveryList()).toEqual([list[0], list[2]]);
    expect(await svc.restoreRecovery(list[2]!.id)).toMatchObject({ ok: true, data: { params: { cols: 13 } } });
    expect(await svc.restoreRecovery(list[0]!.id)).toMatchObject({ ok: true, data: { params: { cols: 21 } } });
    expect(RecoveryListSchema.safeParse([...list, list[0]]).success).toBe(false);
    expect(RecoveryListSchema.safeParse([list[0], list[0]]).success).toBe(false);
    expect(RecoveryInfoSchema.safeParse({ ...list[0], name: 'private/demo' }).success).toBe(false);
    expect(RecoveryInfoSchema.safeParse({ ...list[0], path: file }).success).toBe(false);
  });

  it('T-ARC-10 同名同时间文件被替换、轮换或重启后，旧编号不能读取或清理新稿', async () => {
    const first = await boot();
    await first.svc.writeRecovery(null, data({ cols: 13 }));
    const { svc, recovery } = await boot();
    const id = await latest(svc);
    const slot = join(dir, 'recovery', 'previous.json');
    const previous = JSON.parse(readFileSync(slot, 'utf8'));
    previous.project.params.cols = 18;
    writeFileSync(slot, JSON.stringify(previous));
    expect(await svc.discardRecovery(id)).toBe(false);
    expect(await svc.restoreRecovery(id)).toEqual({ ok: false, error: 'missing' });
    const updated = await latest(svc);
    expect(updated).not.toBe(id);
    expect(await svc.restoreRecovery(updated)).toMatchObject({ ok: true, data: { params: { cols: 18 } } });
    await svc.writeRecovery(null, data({ cols: 22 }));
    await recovery.rotate();
    expect(await svc.discardRecovery(updated)).toBe(false);
    expect(await svc.restoreRecovery(updated)).toEqual({ ok: false, error: 'missing' });
    const next = await latest(svc);
    const reboot = await boot();
    expect(await reboot.svc.discardRecovery(next)).toBe(false);
    expect(await reboot.svc.recoveryList()).toHaveLength(2);
    writeFileSync(slot, '{');
    const older = await latest(reboot.svc);
    expect(await reboot.svc.restoreRecovery(older)).toMatchObject({ ok: true, data: { params: { cols: 18 } } });
  });
});

describe('T-ARC-10 界面什么时候写', () => {
  const project = useProjectStore.getState;
  const template = sourceFromDoc(draftRef(), newAnimationDoc('A'));
  const writeRecovery = vi.fn((_handle: string | null, _data: ProjectData | null) => Promise.resolve());
  const setUnsaved = vi.fn((_unsaved: boolean) => Promise.resolve());
  const edit = () => project().setOutput({ ...project().output, width: project().output.width + 2 });
  let stop: () => void;
  beforeAll(() => initI18n('en'));
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { allay: { project: { writeRecovery }, window: { setUnsaved } } });
    writeRecovery.mockClear();
    setUnsaved.mockClear();
    project().reset({ template, name: null, handle: null });
    stop = startRecovery();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('停手后写一次；保存后删掉；告诉主进程的只有变化', () => {
    edit();
    edit();
    expect(setUnsaved.mock.calls).toEqual([[true]]);
    vi.advanceTimersByTime(RECOVERY_IDLE_MS - 1);
    expect(writeRecovery).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(writeRecovery).toHaveBeenCalledTimes(1);
    expect(writeRecovery.mock.calls[0]![1]).toMatchObject({ output: { width: project().output.width } });
    project().markSaved('a', 'h');
    expect(writeRecovery).toHaveBeenLastCalledWith(null, null);
    expect(setUnsaved).toHaveBeenLastCalledWith(false);
  });

  it('T-ARC-9 输入立刻保护关窗，解析失败时保留保护，恢复文件仍只写合法文档', () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    const code = new CodeSync(template.animation!.text, () => undefined, { valid: () => false, commit: setAnimationText });
    code.typed('{');
    try {
      expect(setUnsaved.mock.calls).toEqual([[true]]);
      code.typed('{ "broken":');
      code.flush();
      expect(setUnsaved.mock.calls).toEqual([[true]]);
      expect(project().template?.animation?.issues.length).toBeGreaterThan(0);
      vi.advanceTimersByTime(RECOVERY_IDLE_MS);
      expect(writeRecovery.mock.calls[0]![1]?.animation).toEqual(template.animation!.doc);
      expect(project().template?.animation?.text).toBe('{ "broken":');
    } finally {
      code.flush();
    }
  });

  it('一直不停手也会隔一阵写一次', () => {
    for (let ms = 0; ms < RECOVERY_MAX_MS; ms += 500) {
      edit();
      vi.advanceTimersByTime(500);
    }
    expect(writeRecovery).toHaveBeenCalledTimes(1);
  });

  it('改完换成别的模板：副本留着换掉之前的那份，还没来得及写的当场写；换过去的也改了才盖掉', () => {
    const other = sourceFromDoc(draftRef(), newAnimationDoc('B'));
    const plain = { ...other, animation: undefined, params: [], hidden: [] } as unknown as typeof other;
    project().setAnimationSource(sourceFromDoc(template.ref, { ...template.animation!.doc, duration: 3 }));
    project().setTemplate(plain);
    expect(writeRecovery).toHaveBeenCalledTimes(1);
    expect(writeRecovery.mock.calls[0]![1]).toMatchObject({ animation: { duration: 3 } });
    vi.advanceTimersByTime(RECOVERY_MAX_MS);
    expect(writeRecovery).toHaveBeenCalledTimes(1);
    expect(setUnsaved.mock.calls).toEqual([[true]]);
    edit();
    vi.advanceTimersByTime(RECOVERY_IDLE_MS);
    expect(writeRecovery).toHaveBeenCalledTimes(2);
    expect(writeRecovery.mock.calls[1]![1]!.template).toEqual(plain.ref);
    project().markSaved('a', 'h');
    expect(writeRecovery).toHaveBeenLastCalledWith(null, null);
  });

  it('没写过就不去删；马上写（重新载入之前）', async () => {
    project().reset({ template, name: null, handle: null });
    expect(writeRecovery).not.toHaveBeenCalled();
    edit();
    await flushRecovery();
    expect(writeRecovery).toHaveBeenCalledTimes(1);
    await flushRecovery();
    vi.advanceTimersByTime(RECOVERY_MAX_MS);
    expect(writeRecovery).toHaveBeenCalledTimes(1);
  });

  it('T-ARC-10 已发出但尚未写完的请求也要等；失败不能当成已落盘，重试可恢复', async () => {
    let fail!: () => void;
    writeRecovery.mockImplementationOnce(() => new Promise<void>((_, reject) => {
      fail = () => reject(new Error('recovery-write-failed'));
    }));
    edit();
    vi.advanceTimersByTime(RECOVERY_IDLE_MS);
    const pending = flushRecovery();
    fail();
    expect(await pending).toBe(false);
    expect(await flushRecovery()).toBe(true);
    expect(writeRecovery).toHaveBeenCalledTimes(2);
  });
});
