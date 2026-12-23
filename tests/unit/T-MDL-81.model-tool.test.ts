// 外部建模软件（docs/model-editor.md 第 6 节）：全部对着本机假服务和假程序，不访问真实网络
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkToolUrl, discoverModelTool, ModelToolService } from '../../apps/desktop/src/main/model-tool';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import type { ModelToolEdit, ModelToolState } from '../../apps/desktop/src/shared/model-tool';
import type { ModelTool } from '../../packages/host-api/src/index';
import { robotModel } from './helpers/bbmodel-fixtures';

const BODY = Buffer.alloc(300_000, 7);
const ASSET = 'https://github.com/example/tool/releases/download/v1.0.0/tool_1.0.0.exe';
const tool: ModelTool = {
  name: 'Fake Tool', version: '1.0.0', publisher: 'example', license: 'MIT', homepage: 'https://github.com/example/tool',
  downloads: { win32: { url: ASSET, size: BODY.length, sha256: createHash('sha256').update(BODY).digest('hex') } },
  args: (file, profile) => (profile ? ['--profile', profile, file] : [file]),
};
const log = { file: null, debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

let dir: string;
let server: Server | null = null;
let service: ModelToolService | null = null;
beforeEach(async () => { dir = await mkdtemp(join(process.cwd(), '.mdl-tool-')); });
afterEach(async () => {
  service?.close();
  server?.closeAllConnections();
  server?.close();
  server = service = null;
  await rm(dir, { recursive: true, force: true });
});

async function setup(handler: RequestListener = (_req, res) => res.end(BODY), platform = 'win32') {
  server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const edits: ModelToolEdit[] = [];
  const states: ModelToolState[] = [];
  const launch = vi.fn(async (_program: string, _args: readonly string[]) => true);
  const pickProgram = vi.fn(async (): Promise<string | null> => join(dir, 'mine.exe'));
  const models = new UserModelStore(join(dir, 'library'), () => undefined);
  const make = () => new ModelToolService({
    found: { id: 'fake', tool }, dir: join(dir, 'tool'), platform, log, models, pickProgram, launch,
    onChanged: (s) => states.push(s), onEdit: (e) => edits.push(e), testOrigin: `http://127.0.0.1:${(server!.address() as AddressInfo).port}`,
  });
  service = make();
  const saved = await models.save('robot/1', Buffer.from(JSON.stringify(robotModel())));
  if (!('ok' in saved) || !saved.ok) throw new Error('fixture');
  return { s: service, make, edits, states, launch, pickProgram, models, model: saved.model.id };
}
const app = () => join(dir, 'tool/fake/app');

describe('T-MDL-81 下载', () => {
  it('只认官方主机的 https 默认端口', () => {
    for (const ok of [ASSET, 'https://release-assets.githubusercontent.com/x?sig=1']) expect(checkToolUrl(ok).href).toBe(ok);
    for (const bad of ['http://github.com/x', 'https://github.com:444/x', 'https://a@github.com/x', 'https://github.com.evil.example/x', 'https://evil.githubusercontent.com/x', 'file:///x', 'x'])
      expect(() => checkToolUrl(bad), bad).toThrow();
  });

  it('不点下载就没有请求；跟着重定向下载，校验通过才改名；能删掉', async () => {
    const seen: string[] = [];
    const { s, states } = await setup((req, res) => {
      seen.push(req.url!);
      expect(Object.keys(req.headers).filter((h) => /cookie|authorization|referer/.test(h))).toEqual([]);
      if (req.url!.startsWith('/example')) res.writeHead(302, { location: 'https://release-assets.githubusercontent.com/file?sig=1' }).end();
      else res.end(BODY);
    });
    expect(await s.state()).toMatchObject({ status: 'absent', own: null, download: { url: ASSET, size: BODY.length } });
    expect(seen).toEqual([]);
    expect(await s.act('download')).toMatchObject({ status: 'downloaded', error: null });
    expect(seen).toEqual([new URL(ASSET).pathname, '/file']);
    expect(states[0]!.status).toBe('downloading');
    expect(await readdir(app())).toEqual(['tool_1.0.0.exe']);
    expect(await s.act('remove')).toMatchObject({ status: 'absent', error: null });
    expect(existsSync(app())).toBe(false);
  });

  it.each<[string, RequestListener, string]>([
    ['内容被换过', (_q, r) => r.end(Buffer.alloc(BODY.length, 8)), 'checksum'],
    ['比说好的大', (_q, r) => r.end(Buffer.concat([BODY, BODY])), 'checksum'],
    ['只有一半', (_q, r) => r.end(BODY.subarray(9)), 'checksum'],
    ['跳去别的主机', (_q, r) => r.writeHead(302, { location: 'https://evil.example/x' }).end(), 'network'],
    ['找不到', (_q, r) => r.writeHead(404).end(), 'network'],
  ])('%s：报错，什么都不留下', async (_name, handler, error) => {
    const { s, launch, model } = await setup(handler);
    expect(await s.act('download')).toMatchObject({ status: 'absent', error });
    expect(await readdir(app())).toEqual([]);
    expect(await s.open('L1', model)).toEqual({ ok: false, error: 'no-program' });
    expect(launch).not.toHaveBeenCalled();
  });

  it('下到一半取消：不算出错，不留半成品', async () => {
    const { s } = await setup((_q, r) => void r.write(BODY.subarray(0, 1000)));
    const pending = s.act('download');
    await vi.waitFor(async () => expect((await readdir(app())).length).toBe(1));
    await s.act('cancel');
    expect(await pending).toMatchObject({ status: 'absent', error: null });
    expect(await readdir(app())).toEqual([]);
  });
});

describe('T-MDL-82 启动', () => {
  it('下载的那份每次启动前再校验；被改过就删掉、不启动', async () => {
    const { s, launch, model } = await setup();
    await s.act('download');
    expect(await s.open('L1', model)).toEqual({ ok: true });
    const [program, args] = launch.mock.calls[0]!;
    expect(program).toBe(join(app(), 'tool_1.0.0.exe'));
    expect(args.slice(0, 2)).toEqual(['--profile', join(dir, 'tool/fake/profile')]);
    // 文件名里没有路径分隔符
    expect(args[2]).toMatch(/[\\/]robot_1\.bbmodel$/);
    await writeFile(program, Buffer.alloc(BODY.length, 9));
    expect(await s.open('L1', model)).toEqual({ ok: false, error: 'checksum' });
    expect(launch).toHaveBeenCalledTimes(1);
    expect(await s.state()).toMatchObject({ status: 'absent', error: 'checksum' });
  });

  it('选用本机那份：不用下载，重开应用还记得，不给它换数据目录；取消不变；没有官方下载的系统也能用', async () => {
    const { s, make, launch, pickProgram, model } = await setup(undefined, 'linux');
    expect(await s.act('download')).toMatchObject({ download: null, status: 'absent' });
    const mine = join(dir, 'mine.exe');
    expect(await s.act('choose')).toMatchObject({ own: mine });
    pickProgram.mockResolvedValueOnce(null);
    expect(await s.act('choose')).toMatchObject({ own: mine });
    expect(await make().state()).toMatchObject({ own: mine });
    expect(await s.open('L1', model)).toEqual({ ok: true });
    expect(launch.mock.calls[0]).toEqual([mine, [expect.stringMatching(/\.bbmodel$/)]]);
    launch.mockResolvedValueOnce(false);
    expect(await s.open('L1', model)).toEqual({ ok: false, error: 'launch' });
    expect(await s.open('L1', '0'.repeat(64))).toEqual({ ok: false, error: 'missing-model' });
    expect(await s.act('forget')).toMatchObject({ own: null });
  });

  it('没有带模块时什么都没有', async () => {
    expect(discoverModelTool({})).toBeNull();
    expect(discoverModelTool({ '/x/packages/optional/fake/src/model-tool.ts': tool })).toEqual({ id: 'fake', tool });
    expect(discoverModelTool({ '/x/packages/optional/fake/src/model-tool.ts': { ...tool, downloads: { win32: { ...tool.downloads.win32!, url: 'http://github.com/x' } } } })).toBeNull();
    const none = new ModelToolService({ found: null, dir, platform: 'win32', log, models: new UserModelStore(dir, () => undefined), pickProgram: async () => null, onChanged: vi.fn(), onEdit: vi.fn() });
    expect(await none.state()).toBeNull();
    expect(await none.act('download')).toBeNull();
    expect(await none.open('L1', '0'.repeat(64))).toEqual({ ok: false, error: 'no-program' });
  });
});

describe('T-MDL-83 保存后读回来', () => {
  it('每存一次是库里一个新模型，原来的不动；坏文件只报错；同一个接着改用同一份文件', async () => {
    const { s, edits, launch, models, model } = await setup();
    await s.act('choose');
    await s.open('L1', model);
    const file = launch.mock.calls[0]![1].at(-1)!;
    const original = await readFile(file);
    const changed = (name: string) => JSON.stringify({ ...robotModel(), name });

    await writeFile(file, changed('one'));
    await vi.waitFor(() => expect(edits).toHaveLength(1), 5000);
    const first = edits[0]!;
    expect(first).toMatchObject({ layer: 'L1', known: [model], created: true, result: { ok: true, model: { name: 'robot/1' } } });
    const id = 'ok' in first.result && first.result.ok ? first.result.model.id : '';
    expect(Buffer.from((await models.read(model))!)).toEqual(original);

    // 写到一半的不报：隔一会儿内容还在变就接着等
    await writeFile(file, '{"meta":');
    await new Promise((done) => setTimeout(done, 250));
    await writeFile(file, changed('two'));
    await vi.waitFor(() => expect(edits).toHaveLength(2), 5000);
    expect(edits[1]).toMatchObject({ known: [model, id], created: true, result: { ok: true } });

    await writeFile(file, 'not a model');
    await vi.waitFor(() => expect(edits).toHaveLength(3), 5000);
    expect(edits[2]).toMatchObject({ created: false, result: { ok: false, error: 'not-json' } });
    expect(await models.list()).toHaveLength(3);

    const last = edits[1]!.result;
    await s.open('L1', 'ok' in last && last.ok ? last.model.id : '');
    expect(launch.mock.calls[1]![1].at(-1)).toBe(file);
    await s.open('L2', model);
    expect(dirname(launch.mock.calls[2]![1].at(-1)!)).not.toBe(dirname(file));
  });
});
