// 模板开发模式的主进程部分（docs/08-milestones.md MD-a；docs/code-editing-and-mcp-plan.md H8、H10）：
// 监视服务（防抖、内容哈希去重、忽略临时文件、自己写入不触发、原子保存只触发一次、目录外的路径被拒绝）、
// 复制内置模板、写入类型定义与 jsconfig.json、打开文件夹。用临时目录和真实的文件系统事件，模板是测试时生成的。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateWatcher, hashTemplateDir, isIgnoredTemplateFile, type TemplateChangeEvent } from '../../apps/desktop/src/main/templates/dev-watcher';
import { annotateBundledTemplate, TemplateDevService } from '../../apps/desktop/src/main/templates/dev-service';
import { TEMPLATE_API_DTS } from '../../apps/desktop/src/main/templates/template-api-dts';
import type { TemplateService } from '../../apps/desktop/src/main/templates/service';
import { TEMPLATE_JSCONFIG, templateJsconfigText } from '../../apps/desktop/src/shared/template-dev';
import type { TemplateDevChange } from '../../apps/desktop/src/shared/templates';
import { analyzeTemplateCode } from '../../apps/desktop/src/shared/template-code';
import { templateDirs } from '../../scripts/build-templates';
import { BASE_CODE, baseManifest, basePackage, buildBuiltins, log, makeService, writePackage } from './helpers/template-fixtures';

const DEBOUNCE = 60;
/** 文件系统事件的到达和防抖都需要时间：等到“安静”之后再判断 */
const settle = (ms = DEBOUNCE * 6 + 300) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(get: () => T | undefined, timeoutMs = 5000): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = get();
    if (v !== undefined) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

function writeTemplate(root: string, id: string, version: string, code = BASE_CODE): string {
  const dir = join(root, id, version);
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(baseManifest({ id, version })));
  writeFileSync(join(dir, 'template.js'), code);
  return dir;
}

it('H10 直接监视系统临时目录下的模板，长路径的修改能触发同一模板的事件', async () => {
  // Windows 运行器的 tmpdir() 可能包含 8.3 短名，这里保留传给服务的原始拼写。
  const root = mkdtempSync(join(tmpdir(), 'allay-watch-path-'));
  const watcher = new TemplateWatcher({ root, log, debounceMs: DEBOUNCE });
  try {
    const dir = writeTemplate(root, 'user.test.a', '1.0.0');
    const events: TemplateChangeEvent[] = [];
    watcher.onChange((e) => events.push(e));
    await watcher.start();
    const canonical = realpathSync.native(dir);
    writeFileSync(join(canonical, 'template.js'), `${BASE_CODE}\n// edited\n`);
    const change = await waitFor(() => events[0]);
    expect(change).toMatchObject({ id: 'user.test.a', version: '1.0.0', change: 'changed', hash: await hashTemplateDir(canonical) });
    expect(await watcher.resolveDir('user.test.a', '1.0.0')).toBe(canonical);
  } finally {
    watcher.close();
    rmSync(root, { recursive: true, force: true });
  }
});

describe('H10 模板目录的监视服务', () => {
  let base: string;
  let root: string;
  let watcher: TemplateWatcher;
  let events: TemplateChangeEvent[];

  beforeEach(async () => {
    // 真实路径：CI 上 TEMP 是 8.3 短名（RUNNER~1），被测代码按真实路径（长名）比较
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'allay-watch-')));
    root = join(base, 'templates');
    writeTemplate(root, 'user.test.a', '1.0.0');
    watcher = new TemplateWatcher({ root, log, debounceMs: DEBOUNCE });
    events = [];
    watcher.onChange((e) => events.push(e));
    await watcher.start();
  });

  afterEach(() => {
    watcher.close();
    rmSync(base, { recursive: true, force: true });
  });

  it('启动时记下现有模板的哈希；改 template.js 报一次 changed，带新的内容哈希', async () => {
    const before = watcher.hashOf('user.test.a', '1.0.0');
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(root, 'user.test.a', '1.0.0', 'template.js'), `${BASE_CODE}\n// edited\n`);
    await waitFor(() => events[0]);
    await settle();
    expect(events).toHaveLength(1);
    const hash = await hashTemplateDir(join(root, 'user.test.a', '1.0.0'));
    expect(events[0]).toEqual({ id: 'user.test.a', version: '1.0.0', change: 'changed', hash });
    expect(hash).not.toBe(before);
  });

  it('内容没变（原样重写、只改了时间戳）不报', async () => {
    const file = join(root, 'user.test.a', '1.0.0', 'template.js');
    writeFileSync(file, readFileSync(file));
    await settle();
    expect(events).toEqual([]);
  });

  it('原子保存（写临时文件再改名覆盖）只触发一次', async () => {
    const dir = join(root, 'user.test.a', '1.0.0');
    for (let i = 0; i < 3; i++) {
      // 编辑器常见的做法：写 .tmp / ~ 文件，再改名覆盖目标；连续保存三次
      const tmp = join(dir, `template.js.${i}.tmp`);
      writeFileSync(tmp, `${BASE_CODE}\n// save ${i}\n`);
      renameSync(tmp, join(dir, 'template.js'));
    }
    await waitFor(() => events[0]);
    await settle();
    expect(events.map((e) => e.change)).toEqual(['changed']);
    expect(events[0]!.hash).toBe(await hashTemplateDir(dir));
  });

  it('临时文件、交换文件、类型定义、jsconfig、.vscode 的改动不报', async () => {
    const dir = join(root, 'user.test.a', '1.0.0');
    for (const name of ['template.js~', '.template.js.swp', '#template.js#', 'template.js.crswap', '4913', 'template-api.d.ts', 'jsconfig.json', 'notes.md']) writeFileSync(join(dir, name), 'x');
    mkdirSync(join(dir, '.vscode'));
    writeFileSync(join(dir, '.vscode', 'settings.json'), '{}');
    // 版本目录旁边的安装元数据、暂存区也不算
    writeFileSync(join(root, 'user.test.a', '1.0.0.meta.json'), '{}');
    mkdirSync(join(root, '.staging', 'x'), { recursive: true });
    writeFileSync(join(root, '.staging', 'x', 'template.js'), 'x');
    await settle();
    expect(events).toEqual([]);
  });

  it('assets/ 里的图片算模板内容', async () => {
    writeFileSync(join(root, 'user.test.a', '1.0.0', 'assets', 'logo.png'), 'png');
    await waitFor(() => events[0]);
    expect(events[0]).toMatchObject({ id: 'user.test.a', change: 'changed' });
  });

  it('新出现的模板报 added，删掉的报 removed（hash 为 null）', async () => {
    writeTemplate(root, 'user.test.b', '2.0.0');
    await waitFor(() => events.find((e) => e.id === 'user.test.b'));
    rmSync(join(root, 'user.test.a'), { recursive: true, force: true });
    await waitFor(() => events.find((e) => e.id === 'user.test.a'));
    await settle();
    expect(events.map((e) => `${e.id}@${e.version}:${e.change}:${e.hash === null ? 'null' : 'hash'}`).sort()).toEqual(['user.test.a@1.0.0:removed:null', 'user.test.b@2.0.0:added:hash']);
  });

  it('自己写入不触发事件（ownWrite 期间的事件不报，之后按新内容比较）', async () => {
    await watcher.ownWrite('user.test.a', '1.0.0', async () => {
      writeFileSync(join(root, 'user.test.a', '1.0.0', 'template.js'), `${BASE_CODE}\n// by the app\n`);
      // 模拟慢的写入：事件在写入期间就到了、防抖也到点了
      await settle(DEBOUNCE * 3);
      writeFileSync(join(root, 'user.test.a', '1.0.0', 'manifest.json'), JSON.stringify(baseManifest({ id: 'user.test.a', version: '1.0.0', name: 'renamed' })));
    });
    await settle();
    expect(events).toEqual([]);
    expect(watcher.hashOf('user.test.a', '1.0.0')).toBe(await hashTemplateDir(join(root, 'user.test.a', '1.0.0')));
    // 之后用户自己改，照常报
    writeFileSync(join(root, 'user.test.a', '1.0.0', 'template.js'), `${BASE_CODE}\n// by the user\n`);
    await waitFor(() => events[0]);
    expect(events[0]).toMatchObject({ change: 'changed' });
  });

  it('T-DEV-2 目录核对尚未返回时，应用完成同版本重装，不能再用旧结果报告删除', async () => {
    const id = 'user.test.a';
    const version = '1.0.0';
    const dir = join(root, id, version);
    const resolve = watcher.resolveDir.bind(watcher);
    let reinstalled = false;
    const resolving = vi.spyOn(watcher, 'resolveDir').mockImplementationOnce(async () => {
      const found = await resolve(id, version);
      await watcher.ownWrite(id, version, async () => {
        writeTemplate(root, id, version);
      });
      reinstalled = true;
      return found;
    });
    try {
      rmSync(dir, { recursive: true });
      await waitFor(() => reinstalled || undefined);
      await settle();
      expect(events).toEqual([]);
      expect(watcher.hashOf(id, version)).toBe(await hashTemplateDir(dir));
    } finally {
      resolving.mockRestore();
    }
  });

  it('目录外的路径被拒绝：非法的 id 和版本、穿越、指向目录外的目录联接', async () => {
    expect(await watcher.resolveDir('user.test.a', '1.0.0')).toBe(join(root, 'user.test.a', '1.0.0'));
    expect(await watcher.resolveDir('..', '1.0.0')).toBeNull();
    expect(await watcher.resolveDir('user.test.a', '..')).toBeNull();
    expect(await watcher.resolveDir('user.test.a', '../../x')).toBeNull();
    expect(await watcher.resolveDir('C:\\Windows', '1.0.0')).toBeNull();
    expect(await watcher.resolveDir('user.test.missing', '1.0.0')).toBeNull();
    // 用户模板目录里的一个版本目录其实是指向外面的目录联接（Windows 上不需要管理员权限）
    const outside = join(base, 'outside');
    writeTemplate(outside, 'user.test.c', '1.0.0');
    mkdirSync(join(root, 'user.test.c'), { recursive: true });
    symlinkSync(join(outside, 'user.test.c', '1.0.0'), join(root, 'user.test.c', '1.0.0'), 'junction');
    expect(await watcher.resolveDir('user.test.c', '1.0.0')).toBeNull();
  });

  it('isIgnoredTemplateFile：只认 manifest.json、template.js、assets/**', () => {
    expect(isIgnoredTemplateFile('template.js')).toBe(false);
    expect(isIgnoredTemplateFile('manifest.json')).toBe(false);
    expect(isIgnoredTemplateFile('assets/a/b.png')).toBe(false);
    for (const p of ['template.js~', 'assets/.x.png.swp', 'jsconfig.json', 'template-api.d.ts', 'README.md', '../template.js', 'assets/../template.js', 'assets/~$x.png']) {
      expect(isIgnoredTemplateFile(p), p).toBe(true);
    }
  });
});

describe('模板开发模式：复制内置模板、写类型定义、打开文件夹', () => {
  let base: string;
  let userData: string;
  let svc: TemplateService;
  let dev: TemplateDevService;
  let opened: string[];
  let changes: TemplateDevChange[];

  beforeAll(async () => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'allay-dev-')));
    await buildBuiltins(join(base, 'builtin'));
  }, 60_000);

  afterAll(() => rmSync(base, { recursive: true, force: true }));

  beforeEach(async () => {
    userData = mkdtempSync(join(base, 'user-'));
    svc = await makeService(userData, join(base, 'builtin'));
    opened = [];
    changes = [];
    dev = new TemplateDevService({
      templates: svc,
      watcher: new TemplateWatcher({ root: join(userData, 'templates'), log, debounceMs: DEBOUNCE }),
      templateApiDts: TEMPLATE_API_DTS,
      openFolder: async (dir) => {
        opened.push(dir);
        return '';
      },
      log,
    });
    dev.onChange((c) => changes.push(c));
    await dev.start();
  });

  afterEach(() => dev.close());

  it('复制内置模板：新的用户 id（不以 allay. 开头）、版本 1.0.0、文件夹里有类型定义和 jsconfig；自己的写入不触发事件', async () => {
    const r = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0', name: '我的方块擦除' });
    if (!r.ok) throw new Error(r.error);
    expect(r.entry.id).toMatch(/^user\.[0-9a-f]{6}\.block-wipe$/);
    expect(r.entry).toMatchObject({ version: '1.0.0', source: 'user', kind: 'script' });
    expect(r.entry.manifest.name).toBe('我的方块擦除');
    expect(svc.list().some((e) => e.id === r.entry.id)).toBe(true);
    const dir = svc.userTemplateDir(r.entry.id, '1.0.0')!;
    expect(readFileSync(join(dir, 'template-api.d.ts'), 'utf8')).toBe(TEMPLATE_API_DTS);
    expect(readFileSync(join(dir, 'jsconfig.json'), 'utf8')).toBe(templateJsconfigText());
    // 读回来能装载：代码与内置的同源（只多一行类型注解），manifest 的参数不变
    const bundle = await svc.read(r.entry.id, '1.0.0');
    const builtin = await svc.read('allay.builtin.block-wipe', '1.0.0');
    expect(bundle!.code).toContain("/** @type {import('./template-api').TemplateModule} */");
    expect(bundle!.code.replace("/** @type {import('./template-api').TemplateModule} */\n", '')).toBe(builtin!.code);
    expect(bundle!.resolved.params).toEqual(builtin!.resolved.params);
    await settle();
    expect(changes).toEqual([]);
    // 重启后照样在
    const again = await makeService(join(dir, '..', '..', '..'), join(base, 'builtin'));
    expect(again.list().some((e) => e.id === r.entry.id && e.source === 'user')).toBe(true);
  });

  it('T-DEV-5 读写源码：内置只读；写用户模板要带对的内容版本（外部改过就是 conflict），语法错误不写；写完监视服务照常报改动', async () => {
    const builtin = await dev.readSource({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    expect(builtin).toMatchObject({ ok: true, readOnly: true, version: 'builtin:allay.builtin.block-wipe@1.0.0' });
    expect(await dev.writeSource({ id: 'allay.builtin.block-wipe', version: '1.0.0', source: BASE_CODE, baseVersion: 'x' })).toEqual({ ok: false, error: 'not-user' });

    const c = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!c.ok) throw new Error(c.error);
    const ref = { id: c.entry.id, version: '1.0.0' };
    const read = await dev.readSource(ref);
    if (!read.ok) throw new Error(read.error);
    expect(read.readOnly).toBe(false);
    expect(read.version).toBe(await hashTemplateDir(svc.userTemplateDir(ref.id, ref.version)!));

    expect(await dev.writeSource({ ...ref, source: 'export default {', baseVersion: read.version })).toMatchObject({ ok: false, error: 'invalid', diagnostic: { kind: 'compile' } });
    expect(await dev.writeSource({ ...ref, source: BASE_CODE, baseVersion: 'stale' })).toEqual({ ok: false, error: 'conflict', currentVersion: read.version });

    const w = await dev.writeSource({ ...ref, source: `${BASE_CODE}\n// edited\n`, baseVersion: read.version });
    if (!w.ok) throw new Error(w.error);
    expect(w.version).not.toBe(read.version);
    expect(readFileSync(join(svc.userTemplateDir(ref.id, ref.version)!, 'template.js'), 'utf8')).toBe(`${BASE_CODE}\n// edited\n`);
    // 不算“自己的写入”：监视服务照常报，热重载照常走
    // 全量单元测试并行时文件系统事件可能来得慢：放宽到 15 秒
    await waitFor(() => changes.find((e) => e.id === ref.id && e.hash === w.version), 15_000);
  });

  it('T-ANIM-4 自建动画转为模板：主进程自己校验文档，写出 manifest、template.js、animation.json 和类型定义，模板列表里有它', async () => {
    const { newAnimationDoc, serializeAnimation } = await import('../../apps/desktop/src/shared/animation/schema');
    expect(await dev.createFromAnimation('{ not json')).toMatchObject({ ok: false, error: 'invalid' });
    const r = await dev.createFromAnimation(serializeAnimation(newAnimationDoc('My Intro!')));
    if (!r.ok) throw new Error(r.error);
    expect(r.entry.id).toMatch(/^user\.[0-9a-f]{6}\.my-intro$/);
    expect(r.entry).toMatchObject({ version: '1.0.0', source: 'user', kind: 'script' });
    const dir = svc.userTemplateDir(r.entry.id, '1.0.0')!;
    for (const f of ['manifest.json', 'template.js', 'animation.json', 'template-api.d.ts', 'jsconfig.json']) expect(existsSync(join(dir, f))).toBe(true);
    const bundle = await svc.read(r.entry.id, '1.0.0');
    expect(await analyzeTemplateCode(bundle!.code)).toEqual([]);
  });

  it('T-ANIM-30 转为模板时图片图层的本机图片复制进 assets/，文档里换成 asset: 引用；读不出的图片拒绝转换', async () => {
    const { AnimationDocSchema, newAnimationDoc, serializeAnimation } = await import('../../apps/desktop/src/shared/animation/schema');
    const img = join(base, 'pic.png');
    writeFileSync(img, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3]));
    const ref = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('Pic'), layers: [{ id: 'pic', name: 'P', type: 'image', image: `file:${ref}`, props: {} }] });
    expect(await dev.createFromAnimation(serializeAnimation(doc), () => null)).toMatchObject({ ok: false, error: 'invalid' });
    const r = await dev.createFromAnimation(serializeAnimation(doc), (x) => (x === ref ? img : null));
    if (!r.ok) throw new Error(r.error);
    const dir = svc.userTemplateDir(r.entry.id, '1.0.0')!;
    expect(readFileSync(join(dir, 'assets', 'image-pic.png'))).toEqual(readFileSync(img));
    expect(JSON.parse(readFileSync(join(dir, 'animation.json'), 'utf8')).layers[0].image).toBe('asset:image-pic.png');
    expect(await svc.readAsset({ id: r.entry.id, version: '1.0.0' }, 'image-pic.png')).not.toBeNull();
  });

  it('T-MEDIA-6 本机图转模板、重新编辑并另存新模板，原模板卸载后副本仍能取图', async () => {
    const { AnimationDocSchema, newAnimationDoc, serializeAnimation } = await import('../../apps/desktop/src/shared/animation/schema');
    const { encodePng } = await import('../../scripts/mascot-bake/png');
    const image = join(base, 'channel.png');
    const bytes = encodePng({ width: 4, height: 4, data: new Uint8Array(64).fill(240) });
    writeFileSync(image, bytes);
    const file = 'file:3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('Logo'), layers: [{ type: 'image', id: 'logo', image: file, name: 'Logo', props: {} }] });
    const first = await dev.createFromAnimation(serializeAnimation(doc), () => image);
    if (!first.ok) throw new Error(first.error);
    const source = { id: first.entry.id, version: first.entry.version };
    const loaded = await dev.readAnimation(source);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(await dev.createFromAnimation(loaded.text)).toMatchObject({ ok: false, error: 'invalid' });
    const copy = await dev.createFromAnimation(loaded.text, undefined, source);
    if (!copy.ok) throw new Error(copy.error);
    expect(copy.entry.id).not.toBe(source.id);
    expect(await svc.remove(source.id, source.version)).toBe(true);
    const next = { id: copy.entry.id, version: copy.entry.version };
    expect(await dev.readAnimation(next)).toMatchObject({ ok: true, inSync: true, text: loaded.text });
    expect(Buffer.from((await svc.readAsset(next, 'image-logo.png'))!)).toEqual(Buffer.from(bytes));
  });

  it('T-MEDIA-13 公开模板不读或带出封面其他构图版本的私人图片', async () => {
    const { AnimationDocSchema, newAnimationDoc, serializeAnimation } = await import('../../apps/desktop/src/shared/animation/schema');
    const scene = { ...newAnimationDoc('Private'), cover: { t: 0 } };
    const hidden = { ...scene, layers: [{ id: 'pic', name: 'P', type: 'image', image: 'file:3f2504e0-4f89-41d3-9a0c-0305e82c3301', props: {} }] };
    const doc = AnimationDocSchema.parse({ ...scene, cover: { t: 0, versions: [{ id: 'v1', name: 'Other', width: 640, height: 360, fps: 30, doc: hidden }] } });
    const result = await dev.createFromAnimation(serializeAnimation(doc), () => { throw new Error('不应读取其他版本的图'); });
    if (!result.ok) throw new Error(result.error);
    const dir = svc.userTemplateDir(result.entry.id, result.entry.version)!;
    expect(existsSync(join(dir, 'assets'))).toBe(false);
    expect(readFileSync(join(dir, 'animation.json'), 'utf8')).not.toContain('versions');
    expect(readFileSync(join(dir, 'template.js'), 'utf8')).not.toContain('3f2504e0');
  });

  it('更新时有文件正被读取：读完就更新成功；一直占着就报 io，三个文件和图片都是原来的，日志有错误码、没有路径', async () => {
    const { AnimationDocSchema, newAnimationDoc, serializeAnimation } = await import('../../apps/desktop/src/shared/animation/schema');
    const warned: unknown[] = [];
    const quiet = new TemplateDevService({
      templates: svc, watcher: new TemplateWatcher({ root: join(userData, 'templates'), log, debounceMs: DEBOUNCE }), templateApiDts: TEMPLATE_API_DTS,
      openFolder: async () => '', log: { ...log, warn: (...args) => void warned.push(args) },
    });
    const r = await quiet.createFromAnimation(serializeAnimation(newAnimationDoc('Busy')));
    if (!r.ok) throw new Error(r.error);
    const ref = { id: r.entry.id, version: r.entry.version };
    const dir = svc.userTemplateDir(ref.id, ref.version)!;
    const files = () => Object.fromEntries((readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile()).sort().map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
    const image = join(userData, 'busy.png');
    writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3]));
    const file = 'file:3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const doc = newAnimationDoc('Busy 2');
    const text = serializeAnimation(AnimationDocSchema.parse({ ...doc, layers: [...doc.layers, { id: 'pic', name: 'pic', type: 'image', image: file, props: {} }] }));
    const update = () => quiet.updateFromAnimation({ ...ref, text }, () => image);
    const before = files();

    // 排在最后换的 animation.json 被占着：前面换过的都要改回去
    let held = await open(join(dir, 'animation.json'), 'r');
    try {
      const result = await update();
      if (process.platform === 'win32') {
        expect(result).toEqual({ ok: false, error: 'io' });
        expect(files()).toEqual(before);
        expect(warned).toEqual([['templates', 'update from animation failed', { id: ref.id, error: 'EPERM rename' }]]);
      }
    } finally {
      await held.close();
    }

    held = await open(join(dir, 'template.js'), 'r');
    const releasing = new Promise((resolve) => setTimeout(resolve, 200)).then(() => held.close());
    expect(await update()).toMatchObject({ ok: true, entry: { manifest: { name: 'Busy 2' } } });
    await releasing;
    expect(await quiet.readAnimation(ref)).toMatchObject({ ok: true, inSync: true });
    expect(Object.keys(files())).toEqual([...Object.keys(before), join('assets', 'image-pic.png')].sort());
  });

  it('T-ANIM-33 转出来的模板可以重新打开：读 animation.json（template.js 被外部改过时 inSync 为 false），用改过的动画更新原模板（id、版本不变）', async () => {
    const { AnimationDocSchema, newAnimationDoc, serializeAnimation } = await import('../../apps/desktop/src/shared/animation/schema');
    expect(await dev.readAnimation({ id: 'allay.builtin.block-wipe', version: '1.0.0' })).toMatchObject({ ok: false, error: 'not-user' });
    const doc = newAnimationDoc('Round Trip');
    const r = await dev.createFromAnimation(serializeAnimation(doc));
    if (!r.ok) throw new Error(r.error);
    const ref = { id: r.entry.id, version: r.entry.version };
    const read = await dev.readAnimation(ref);
    expect(read).toEqual({ ok: true, text: serializeAnimation(doc), inSync: true });
    // 在外部改 template.js：inSync 为 false
    const dir = svc.userTemplateDir(ref.id, ref.version)!;
    writeFileSync(join(dir, 'template.js'), readFileSync(join(dir, 'template.js'), 'utf8') + '\n// edited\n');
    expect(await dev.readAnimation(ref)).toMatchObject({ ok: true, inSync: false });
    // 更新：名称和图层变了，id、版本不变；三个文件都重写，template.js 又和文档一致
    const next = AnimationDocSchema.parse({ ...doc, name: 'Round Trip 2', layers: [...doc.layers, { id: 'r', name: 'R', type: 'rect', props: {} }] });
    const u = await dev.updateFromAnimation({ ...ref, text: serializeAnimation(next) });
    if (!u.ok) throw new Error(u.error);
    expect(u.entry).toMatchObject({ id: ref.id, version: ref.version, source: 'user' });
    expect(u.entry.manifest.name).toBe('Round Trip 2');
    expect(await dev.readAnimation(ref)).toEqual({ ok: true, text: serializeAnimation(next), inSync: true });
    expect(await analyzeTemplateCode((await svc.read(ref.id, ref.version))!.code)).toEqual([]);
    // 不合法的文档、不是用户模板：拒绝，文件不动
    expect(await dev.updateFromAnimation({ ...ref, text: '{ not json' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await dev.updateFromAnimation({ id: 'allay.builtin.block-wipe', version: '1.0.0', text: serializeAnimation(next) })).toMatchObject({ ok: false, error: 'invalid' });
    expect((await dev.readAnimation(ref)) as { text: string }).toMatchObject({ text: serializeAnimation(next) });
  });

  // 时限按内置模板数算：逐个复制、各建一个 TypeScript 程序做 checkJs，耗时随模板数涨（38 个模板时在开发机上忙的时候就超过了默认的 30 秒，
  // GitHub 的机器更慢）。这是 v0.3.0 发版前的最小处理；发版后要改成不随模板数变慢的做法（例如所有模板共用一个程序）
  const checkJsTimeout = 30_000 + templateDirs().length * 3_000;
  it('复制出来的每个内置模板，按写进去的 jsconfig 做 checkJs：除了已知的一处都没有错误', async () => {
    const options = { ...ts.convertCompilerOptionsFromJson(TEMPLATE_JSCONFIG.compilerOptions, base).options, allowJs: true, noEmit: true };
    // 已知的例外：T3 的源码里有 `tex.image as { width?: number; height?: number }`，打包时类型断言被去掉了，
    // 而 three 把 Texture.image 声明为 unknown（类型面与它一致，见 three-surface.d.ts）。外部编辑器里会在这两行标红，
    // 运行不受影响。别的模板、别的错误一律不许有
    const known: Record<string, string[]> = {
      'allay.builtin.item-stinger': [
        "Property 'width' does not exist on type 'unknown'.",
        "Property 'height' does not exist on type 'unknown'.",
        "Property 'width' does not exist on type 'unknown'.",
        "Property 'height' does not exist on type 'unknown'.",
      ],
    };
    const builtins = svc.list().filter((x) => x.source === 'builtin');
    // 和 packages/templates 下有 manifest 的目录一一对应（数量不写死，模板会越来越多）
    expect(builtins).toHaveLength(templateDirs().length);
    expect(builtins.length).toBeGreaterThanOrEqual(6);
    for (const e of builtins) {
      const r = await dev.copyBuiltin({ id: e.id, version: e.version });
      if (!r.ok) throw new Error(r.error);
      const dir = svc.userTemplateDir(r.entry.id, '1.0.0')!;
      const program = ts.createProgram({ rootNames: [join(dir, 'template.js')], options });
      const diagnostics = ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
      expect(diagnostics, e.id).toEqual(known[e.id] ?? []);
      // 复制出来的代码照样通过安装时的源码预检，没有规则提示
      expect(await analyzeTemplateCode(readFileSync(join(dir, 'template.js'), 'utf8'))).toEqual([]);
    }
  }, checkJsTimeout);

  it('只能复制内置的脚本模板', async () => {
    expect(await dev.copyBuiltin({ id: 'allay.builtin.nope', version: '1.0.0' })).toEqual({ ok: false, error: 'not-found' });
    const r = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!r.ok) throw new Error(r.error);
    expect(await dev.copyBuiltin({ id: r.entry.id, version: '1.0.0' })).toEqual({ ok: false, error: 'not-builtin' });
  });

  it('T-DEV-2 连续原子保存：排队中的清单与该次扫描的哈希相配，不能混入下一次保存的文件', async () => {
    const copied = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!copied.ok) throw new Error(copied.error);
    const { id, version } = copied.entry;
    const dir = svc.userTemplateDir(id, version)!;
    const file = join(dir, 'manifest.json');
    const save = (name: string) => {
      const bytes = Buffer.from(JSON.stringify({ ...copied.entry.manifest, name }));
      writeFileSync(file + '.tmp', bytes);
      renameSync(file + '.tmp', file);
      return bytes;
    };
    const manifest = save('First');
    const hash = (await hashTemplateDir(dir))!;
    save('Second');
    const first = await svc.refreshUser(id, version, { scan: { hash, manifest, hasScript: true }, isCurrent: () => true });
    expect(first).toMatchObject({ manifest: { name: 'First' }, contentHash: hash.slice(0, 16) });
    const second = await svc.refreshUser(id, version);
    expect(second?.manifest.name).toBe('Second');
    expect(second?.contentHash).not.toBe(first?.contentHash);
    expect(await svc.refreshUser(id, version, { scan: { hash, manifest, hasScript: false }, isCurrent: () => true })).toBeNull();
  });

  it.each(['changed', 'removed'] as const)('T-DEV-2 同版本覆盖安装排在外部 %s 的刷新之前，旧事件不能回写或发给界面', async (change) => {
    const copied = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!copied.ok) throw new Error(copied.error);
    const { id, version } = copied.entry;
    const dir = svc.userTemplateDir(id, version)!;
    const staged = await svc.stage(writePackage(join(userData, 'new.zip'), basePackage({ id, version, name: 'New' })));
    if (staged.canceled) throw new Error('不应取消测试模板的安装');
    if (!staged.ok) throw new Error(staged.error.detail);
    expect(staged.replaces).toBe(true);
    dev.close();
    const watcher = new TemplateWatcher({ root: join(userData, 'templates'), log, debounceMs: DEBOUNCE });
    // 两个监听器在同一轮分发里依次入队，稳定复现安装已经排队、刷新拿到旧扫描的顺序。
    let install: ReturnType<TemplateService['commit']> | undefined;
    watcher.onChange((event) => {
      if (event.id === id && event.change === change && !install) install = svc.commit(staged.stagingId, { warnings: [] });
    });
    dev = new TemplateDevService({ templates: svc, watcher, templateApiDts: TEMPLATE_API_DTS, openFolder: async () => '', log });
    dev.onChange((e) => changes.push(e));
    await dev.start();
    const file = join(dir, 'manifest.json');
    if (change === 'removed') rmSync(file);
    else writeFileSync(file, JSON.stringify({ ...copied.entry.manifest, name: 'Old' }));
    const result = await waitFor(() => install);
    if (!result.ok) throw new Error(result.error.detail);
    // 暂存项已经提交，取消它不再改动文件。等这一步结束，前面排队的刷新也已执行。
    await svc.cancel(staged.stagingId);
    expect(svc.list().find((e) => e.id === id && e.version === version)).toEqual(result.entry);
    expect(await svc.archiveHash(id, version)).toBe(await hashTemplateDir(dir));
    expect(changes).toEqual([]);
  });

  it('外部改动：模板服务按新内容刷新，再通知；manifest 坏了时 valid 为 false 并从列表移除', async () => {
    const r = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!r.ok) throw new Error(r.error);
    const dir = svc.userTemplateDir(r.entry.id, '1.0.0')!;
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, name: 'renamed outside' }));
    await waitFor(() => changes[0]);
    expect(changes[0]).toMatchObject({ id: r.entry.id, version: '1.0.0', change: 'changed', valid: true });
    expect(Object.keys(changes[0]!).sort()).toEqual(['change', 'hash', 'id', 'valid', 'version']);
    expect(svc.list().find((e) => e.id === r.entry.id)?.manifest.name).toBe('renamed outside');

    writeFileSync(join(dir, 'manifest.json'), '{ not json');
    await waitFor(() => changes[1]);
    expect(changes[1]).toMatchObject({ change: 'changed', valid: false });
    expect(svc.list().some((e) => e.id === r.entry.id)).toBe(false);
  });

  it('删除、安装等模板服务自己的写入不触发事件', async () => {
    const r = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!r.ok) throw new Error(r.error);
    expect(await svc.remove(r.entry.id, '1.0.0')).toBe(true);
    await settle();
    expect(changes).toEqual([]);
  });

  it('写类型定义、打开文件夹：只对用户模板，路径由主进程决定；内置模板和不存在的模板被拒绝', async () => {
    const r = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!r.ok) throw new Error(r.error);
    const dir = svc.userTemplateDir(r.entry.id, '1.0.0')!;
    rmSync(join(dir, 'template-api.d.ts'));
    expect(await dev.writeDevFiles({ id: r.entry.id, version: '1.0.0' })).toEqual({ ok: true });
    expect(existsSync(join(dir, 'template-api.d.ts'))).toBe(true);

    expect(await dev.openFolder({ id: r.entry.id, version: '1.0.0' })).toEqual({ ok: true });
    // 打开的是文件夹，不是 template.js
    expect(opened).toEqual([dir]);

    for (const bad of [
      { id: 'allay.builtin.block-wipe', version: '1.0.0' },
      { id: 'user.test.none', version: '1.0.0' },
      { id: '..', version: '..' },
    ]) {
      expect(await dev.openFolder(bad)).toEqual({ ok: false, error: 'not-user' });
      expect(await dev.writeDevFiles(bad)).toEqual({ ok: false, error: 'not-user' });
    }
    expect(opened).toEqual([dir]);
    await settle();
    expect(changes).toEqual([]);
  });

  it('模板的文件夹被换成指向外面的目录联接：拒绝（outside），不写也不打开', async () => {
    const r = await dev.copyBuiltin({ id: 'allay.builtin.block-wipe', version: '1.0.0' });
    if (!r.ok) throw new Error(r.error);
    const dir = svc.userTemplateDir(r.entry.id, '1.0.0')!;
    const outside = join(base, `outside-${r.entry.id}`);
    renameSync(dir, outside);
    symlinkSync(outside, dir, 'junction');
    expect(await dev.writeDevFiles({ id: r.entry.id, version: '1.0.0' })).toEqual({ ok: false, error: 'outside' });
    expect(await dev.openFolder({ id: r.entry.id, version: '1.0.0' })).toEqual({ ok: false, error: 'outside' });
    expect(opened).toEqual([]);
  });

  it('annotateBundledTemplate：认不出形状时原样返回', () => {
    expect(annotateBundledTemplate('export default {};')).toBe('export default {};');
    const code = 'var template = {\n  setup() {}\n};\nvar index_default = template;\nexport {\n  index_default as default\n};\n';
    expect(annotateBundledTemplate(code)).toBe(`/** @type {import('./template-api').TemplateModule} */\n${code}`);
  });
});
