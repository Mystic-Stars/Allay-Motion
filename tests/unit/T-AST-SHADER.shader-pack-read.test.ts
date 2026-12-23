import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { findZipShaderRoot, mcVersionFromGameVersion, ShaderPackService, type ShaderPackLimits } from '../../apps/desktop/src/main/resources/shader-packs';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import { solidPng, writeFiles, writeZip, type ZipEntrySpec } from './helpers/resource-fixtures';

// T-AST-SHADER：主进程发现和读取本机光影包（只读、按 id 读取、路径穿越和解压炸弹被拒、坏包不影响其他包）。
// 夹具是测试里现写的最小原创 GLSL，不含任何第三方光影包。

const VSH = '#version 120\nvarying vec2 uv;\nvoid main() { gl_Position = ftransform(); uv = gl_MultiTexCoord0.xy; }\n';
const FSH = '#version 120\nuniform sampler2D colortex0;\nvarying vec2 uv;\nvoid main() { gl_FragData[0] = texture2D(colortex0, uv); }\n';

/** 一个最小光影包的文件（相对包根）；prefix 是外层包装目录 */
function packFiles(prefix = ''): Record<string, Uint8Array | string> {
  return {
    [`${prefix}shaders/final.vsh`]: VSH,
    [`${prefix}shaders/final.fsh`]: FSH,
    [`${prefix}shaders/shaders.properties`]: '\uFEFFsliders=BRIGHTNESS\n',
    [`${prefix}shaders/lang/en_us.lang`]: 'option.BRIGHTNESS=Brightness\n',
    [`${prefix}shaders/textures/noise.png`]: solidPng('#808080'),
    [`${prefix}shaders/lib/common.h`]: '#define PI 3.14\n',
    [`${prefix}shaders/notes.txt`]: 'not collected',
    [`${prefix}README.md`]: 'outside shaders/',
  };
}

const toEntries = (files: Record<string, Uint8Array | string>): ZipEntrySpec[] => Object.entries(files).map(([name, data]) => ({ name, data, method: 'deflate' }));

let dir: string;
let appData: string;
let home: string;
let game: string;
let shaderpacks: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allay-t-ast-shader-'));
  appData = join(dir, 'appdata');
  home = join(dir, 'home');
  game = join(appData, '.minecraft');
  shaderpacks = join(game, 'shaderpacks');
  mkdirSync(shaderpacks, { recursive: true });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function service(limits: Partial<ShaderPackLimits> = {}, mcVersion = 12001): ShaderPackService {
  return new ShaderPackService({ gameEnv: { platform: 'win32', appData, home }, gameDirs: () => [game], mcVersion: () => mcVersion, log: createLogger(null, false), limits });
}

describe('T-AST-SHADER 本机光影包', () => {
  it('T-AST-SHADER 原始格式的贴图和 .mcmeta 一起读出来；它们不改变包的 id，太大的只跳过那一个', async () => {
    const extra = { 'shaders/lut.dat': new Uint8Array([1, 2, 3, 4]), 'shaders/textures/noise.png.mcmeta': '{"texture":{"blur":true}}' };
    writeFiles(join(shaderpacks, 'Pack'), packFiles());
    const id = (await service().list())[0]!.id;
    writeFiles(join(shaderpacks, 'Pack'), extra);
    const svc = service();
    expect((await svc.list())[0]!.id).toBe(id);
    const data = await svc.read(id);
    expect([...data!.textures['lut.dat']!]).toEqual([1, 2, 3, 4]);
    expect(data!.files['textures/noise.png.mcmeta']).toContain('blur');
    rmSync(join(shaderpacks, 'Pack'), { recursive: true });
    for (const [name, files] of [['Folder', null], ['Zipped.zip', 1]] as const) {
      const all = { ...packFiles(), 'shaders/lut.dat': new Uint8Array(3000) };
      if (files) writeZip(join(shaderpacks, name), toEntries(all)); else writeFiles(join(shaderpacks, name), all);
    }
    const small = service({ pngBytes: 2000, dataBytes: 2000 });
    for (const pack of await small.list()) {
      expect(pack.error).toBeUndefined();
      expect((await small.read(pack.id))!.textures['lut.dat']).toBeUndefined();
    }
  });

  it('T-AST-SHADER-1 列出 zip 和文件夹光影包；读取得到相对 shaders/ 的文本和 PNG 原始字节，MC_VERSION 取基底', async () => {
    writeFiles(join(shaderpacks, 'Folder Pack'), packFiles());
    writeZip(join(shaderpacks, 'Zipped.zip'), toEntries({ ...packFiles(), 'shaders/final.fsh': `${FSH}// zipped\n` }));
    writeFileSync(join(shaderpacks, 'Zipped.zip.txt'), 'BRIGHTNESS=2\n'); // Iris 的选项文件，不是候选
    const svc = service({}, 12104);
    const list = await svc.list();
    expect(list.map((p) => [p.name, p.error])).toEqual([
      ['Folder Pack', undefined],
      ['Zipped.zip', undefined],
    ]);
    for (const p of list) expect(p.id).toMatch(/^[0-9a-f]{64}$/);
    expect(list[0]!.id).not.toBe(list[1]!.id);

    const data = await svc.read(list[0]!.id);
    expect(data).not.toBeNull();
    expect(Object.keys(data!.files).sort()).toEqual(['final.fsh', 'final.vsh', 'lang/en_us.lang', 'lib/common.h', 'shaders.properties']);
    expect(data!.files['final.fsh']).toBe(FSH);
    expect(data!.files['shaders.properties']).toBe('sliders=BRIGHTNESS\n'); // 去掉 BOM
    expect(Object.keys(data!.textures)).toEqual(['textures/noise.png']);
    expect(Buffer.from(data!.textures['textures/noise.png']!).equals(Buffer.from(solidPng('#808080')))).toBe(true);
    expect(data!.mcVersion).toBe(12104);
    expect((await svc.read(list[1]!.id))!.files['final.fsh']).toContain('// zipped');
  });

  it('T-AST-SHADER-2 id 按内容算：zip、外层包装目录、文件夹、换位置都是同一个 id；重复的只列一次', async () => {
    writeFiles(join(shaderpacks, 'Unpacked'), packFiles());
    const isolated = join(game, 'versions', 'Iris-1.21.1', 'shaderpacks');
    writeZip(join(isolated, 'Wrapped.zip'), toEntries(packFiles('Wrapped/')));
    const other = join(dir, 'other-machine', '.minecraft');
    writeZip(join(other, 'shaderpacks', 'Renamed.zip'), toEntries(packFiles()));

    const here = await service().list();
    expect(here).toHaveLength(1);
    expect(here[0]!.name).toBe('Unpacked');
    const there = await new ShaderPackService({ gameEnv: { platform: 'win32', appData: join(dir, 'none'), home }, gameDirs: () => [other], mcVersion: () => 12001, log: createLogger(null, false) }).list();
    expect(there.map((p) => p.id)).toEqual([here[0]!.id]);
    expect(findZipShaderRoot(['Wrapped/README.md', 'Wrapped/shaders/final.fsh'])).toBe('Wrapped/shaders/');
    expect(findZipShaderRoot(['assets/minecraft/x.png'])).toBeNull();
  });

  it.each([
    ['../ 穿越', '../evil.fsh'],
    ['多级 ../', 'shaders/../../evil.fsh'],
    ['绝对路径', '/shaders/evil.fsh'],
    ['盘符', 'C:/shaders/evil.fsh'],
    ['反斜杠', 'shaders\\..\\evil.fsh'],
  ])('T-AST-SHADER-3 恶意 zip（%s）整个被拒绝，列出 rejected、读不到，磁盘上没有新文件', async (_label, name) => {
    writeZip(join(shaderpacks, 'Evil.zip'), [...toEntries(packFiles()), { name, data: 'pwned' }]);
    writeFiles(join(shaderpacks, 'Good'), packFiles());
    const svc = service();
    const list = await svc.list();
    const evil = list.find((p) => p.name === 'Evil.zip')!;
    expect(evil.error).toBe('rejected');
    expect(await svc.read(evil.id)).toBeNull();
    expect(list.find((p) => p.name === 'Good')!.error).toBeUndefined();
    expect(existsSync(join(dir, 'evil.fsh'))).toBe(false);
    expect(existsSync(join(game, 'evil.fsh'))).toBe(false);
  });

  it('T-AST-SHADER-4 解压炸弹和超限：谎报大小、单个文件过大、合计过大、文件太多都报错，不影响其他包', async () => {
    const big = 'x'.repeat(64 * 1024);
    // 中央目录说 10 字节，实际解压出 64 KiB（上限压到 32 KiB）
    writeZip(join(shaderpacks, 'Bomb.zip'), [...toEntries(packFiles()), { name: 'shaders/bomb.glsl', data: big, method: 'deflate', declaredSize: 10 }]);
    // 如实声明的过大文件
    writeZip(join(shaderpacks, 'Big.zip'), [...toEntries(packFiles()), { name: 'shaders/big.glsl', data: big, method: 'deflate' }]);
    writeFiles(join(shaderpacks, 'BigFolder'), { ...packFiles(), 'shaders/big.glsl': big });
    // 每个都不大，合计超过文本上限
    const many: Record<string, string> = {};
    for (let i = 0; i < 5; i++) many[`shaders/part${i}.glsl`] = 'y'.repeat(20 * 1024);
    writeFiles(join(shaderpacks, 'Sum'), { ...packFiles(), ...many });
    const manyFiles: Record<string, string> = {};
    for (let i = 0; i < 40; i++) manyFiles[`shaders/f${i}.glsl`] = '//';
    writeZip(join(shaderpacks, 'Many.zip'), toEntries({ ...packFiles(), ...manyFiles }));
    writeFiles(join(shaderpacks, 'Good'), packFiles());

    const svc = service({ textBytes: 32 * 1024, textTotal: 64 * 1024, files: 32 });
    const byName = Object.fromEntries((await svc.list()).map((p) => [p.name, p.error]));
    expect(['too-large', 'rejected']).toContain(byName['Bomb.zip']);
    expect(byName['Big.zip']).toBe('too-large');
    expect(byName.BigFolder).toBe('too-large');
    expect(byName.Sum).toBe('too-large');
    expect(byName['Many.zip']).toBe('too-many-files');
    expect(byName.Good).toBeUndefined();
  });

  it('T-AST-SHADER-5 不是光影包、文件名不安全、超时各有错误代码', async () => {
    writeZip(join(shaderpacks, 'ResourcePack.zip'), [{ name: 'pack.mcmeta', data: '{}' }, { name: 'assets/minecraft/textures/block/x.png', data: solidPng('#ff00ff') }]);
    mkdirSync(join(shaderpacks, 'backup'));
    writeZip(join(shaderpacks, 'Reserved.zip'), [...toEntries(packFiles()), { name: 'shaders/aux.glsl', data: '//' }]);
    writeFileSync(join(shaderpacks, 'NotAZip.zip'), 'plain text');
    const byName = Object.fromEntries((await service().list()).map((p) => [p.name, p.error]));
    expect(byName).toEqual({ 'NotAZip.zip': 'rejected', 'Reserved.zip': 'bad-path', 'ResourcePack.zip': 'no-shaders', backup: 'no-shaders' });

    writeFiles(join(shaderpacks, 'Good'), packFiles());
    const timedOut = await service({ scanTimeoutMs: -1 }).list();
    expect(timedOut.find((p) => p.name === 'Good')!.error).toBe('timeout');
  });

  it('T-AST-SHADER-6 文件夹光影不跟随联接点和符号链接，读不到包外的文件', async () => {
    const outside = join(dir, 'secret');
    writeFiles(outside, { 'secret.glsl': 'SECRET' });
    writeFiles(join(shaderpacks, 'Linked'), packFiles());
    symlinkSync(outside, join(shaderpacks, 'Linked', 'shaders', 'linked'), 'junction');
    symlinkSync(join(shaderpacks, 'Linked'), join(shaderpacks, 'LinkedAlias'), 'junction');
    const svc = service();
    const list = await svc.list();
    expect(list.map((p) => p.name)).toEqual(['Linked']);
    const data = (await svc.read(list[0]!.id))!;
    expect(Object.keys(data.files).some((k) => k.startsWith('linked/'))).toBe(false);
    expect(Object.values(data.files)).not.toContain('SECRET');
  });

  it('T-AST-SHADER-7 只按扫描结果的 id 读取：未知 id、扫描后被改过的包返回 null，重新扫描后得到新 id', async () => {
    writeFiles(join(shaderpacks, 'Dev'), packFiles());
    const svc = service();
    expect(await svc.read('0'.repeat(64))).toBeNull();
    const [before] = await svc.list();
    writeFileSync(join(shaderpacks, 'Dev', 'shaders', 'final.fsh'), `${FSH}// edited\n`);
    expect(await svc.read(before!.id)).toBeNull();
    const [after] = await svc.list();
    expect(after!.id).not.toBe(before!.id);
    expect((await svc.read(after!.id))!.files['final.fsh']).toContain('// edited');
  });

  it('T-AST-SHADER-9 扫描不按后缀禁选，原样读取各维度的所有阶段供引擎判断', async () => {
    const stages = { 'setup.csh': 'compute', 'world-1/shadow.gsh': 'geometry', 'world0/final.tcs': 'control', 'world0/final.tes': 'evaluation' };
    const entries = Object.fromEntries(Object.entries(stages).map(([path, text]) => [`shaders/${path}`, text]));
    writeFiles(join(shaderpacks, 'Folder'), { ...packFiles(), ...entries });
    writeZip(join(shaderpacks, 'Stages.zip'), toEntries(entries));
    const svc = service();
    const list = await svc.list();
    expect(list.map((p) => [p.name, p.error])).toEqual([['Folder', undefined], ['Stages.zip', undefined]]);
    expect(await svc.list()).toEqual(list);
    for (const pack of list) expect((await svc.read(pack.id))?.files).toMatchObject(stages);
  });

  it('T-AST-SHADER-8 MC_VERSION 按游戏版本换算；IPC 只接受 64 位小写十六进制 id', () => {
    expect(mcVersionFromGameVersion('1.20.1')).toBe(12001);
    expect(mcVersionFromGameVersion('1.21.4')).toBe(12104);
    expect(mcVersionFromGameVersion('1.21.11')).toBe(12111);
    expect(mcVersionFromGameVersion('1.21.5-pre1')).toBe(12105);
    expect(mcVersionFromGameVersion('26.1')).toBe(260100);
    expect(mcVersionFromGameVersion('24w14a')).toBe(12001);
    expect(mcVersionFromGameVersion(null)).toBe(12001);

    const args = IPC_ARGS[IPC.resources.readShaderPack];
    expect(args.safeParse(['a'.repeat(64)]).success).toBe(true);
    for (const bad of [[], ['A'.repeat(64)], ['a'.repeat(63)], ['C:\\x\\BSL.zip'], ['../x'], [42], ['a'.repeat(64), 'extra']]) expect(args.safeParse(bad).success).toBe(false);
    expect(IPC_ARGS[IPC.resources.shaderPacks].safeParse([]).success).toBe(true);
    expect(IPC_ARGS[IPC.resources.shaderPacks].safeParse(['C:\\x']).success).toBe(false);
  });
});
