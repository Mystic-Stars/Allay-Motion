// 内嵌的建模组件（docs/model-editor.md 第 6 节）：全部对着本机假服务和假视图，不访问真实网络
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkToolUrl, discoverModelTool, ModelToolService } from '../../apps/desktop/src/main/model-tool';
import { EditorDraftStore } from '../../apps/desktop/src/main/editor-drafts';
import { readBody, serveComponent, type ComponentSession, type ModelToolView } from '../../apps/desktop/src/main/model-tool-view';
import { openZip } from '../../apps/desktop/src/main/resources/zip';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { CONTENT_SECURITY_POLICY, isModelToolRequestAllowed } from '../../apps/desktop/src/main/security-policy';
import type { ModelToolState } from '../../apps/desktop/src/shared/model-tool';
import type { ModelTool } from '../../packages/host-api/src/index';
import { robotModel } from './helpers/bbmodel-fixtures';
import { buildZip } from './helpers/resource-fixtures';

vi.mock('electron', () => ({ session: {}, WebContentsView: class {} }));

const BODY = Buffer.from(buildZip([{ name: 'index.html', data: Buffer.alloc(300_000, 7) }, { name: 'lib/a.js', data: Buffer.from('1') }]));
const ASSET = 'https://github.com/example/tool/releases/download/v1.0.0/tool-1.0.0.zip';
const tool: ModelTool = {
  name: 'Fake Tool', version: '1.0.0', publisher: 'example', license: 'MIT', homepage: 'https://github.com/example/tool',
  download: { url: ASSET, size: BODY.length, sha256: createHash('sha256').update(BODY).digest('hex') },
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

const fakeView = () => ({
  open: vi.fn<ModelToolView['open']>(async (files) => files.close()),
  place: vi.fn(),
  dirty: vi.fn(async () => true),
  collect: vi.fn<ModelToolView['collect']>(async () => null),
  close: vi.fn(),
  clear: vi.fn(async () => undefined),
});

async function setup(handler: RequestListener = (_req, res) => res.end(BODY)) {
  server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const states: ModelToolState[] = [];
  const view = fakeView();
  const onCrashed = vi.fn();
  const models = new UserModelStore(join(dir, 'library'), () => undefined);
  const drafts = new EditorDraftStore(dir, log);
  service = new ModelToolService({
    found: { id: 'fake', tool }, dir: join(dir, 'tool'), log, models, view, onCrashed, drafts,
    onChanged: (s) => states.push(s), testOrigin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
  const saved = await models.save('robot/1', Buffer.from(JSON.stringify(robotModel())));
  if (!('ok' in saved) || !saved.ok) throw new Error('fixture');
  return { s: service, states, view, onCrashed, models, drafts, model: saved.model.id };
}
const app = () => join(dir, 'tool/fake');

describe('T-MDL-81 下载', () => {
  it('只认官方主机的 https 默认端口', () => {
    for (const ok of [ASSET, 'https://release-assets.githubusercontent.com/x?sig=1']) expect(checkToolUrl(ok).href).toBe(ok);
    for (const bad of ['http://github.com/x', 'https://github.com:444/x', 'https://a@github.com/x', 'https://github.com.evil.example/x', 'https://evil.githubusercontent.com/x', 'file:///x', 'x'])
      expect(() => checkToolUrl(bad), bad).toThrow();
  });

  it('不点下载就没有请求；跟着重定向下载，校验通过才改名；能删掉', async () => {
    const seen: string[] = [];
    const { s, states, view } = await setup((req, res) => {
      seen.push(req.url!);
      expect(Object.keys(req.headers).filter((h) => /cookie|authorization|referer/.test(h))).toEqual([]);
      if (req.url!.startsWith('/example')) res.writeHead(302, { location: 'https://release-assets.githubusercontent.com/file?sig=1' }).end();
      else res.end(BODY);
    });
    expect(await s.state()).toMatchObject({ status: 'absent', url: ASSET, size: BODY.length });
    expect(seen).toEqual([]);
    expect(await s.act('download')).toMatchObject({ status: 'downloaded', error: null });
    expect(seen).toEqual([new URL(ASSET).pathname, '/file']);
    expect(states[0]!.status).toBe('downloading');
    expect(await readdir(app())).toEqual(['tool-1.0.0.zip']);
    expect(await s.act('remove')).toMatchObject({ status: 'absent', error: null });
    expect(existsSync(app())).toBe(false);
    expect(view.clear).toHaveBeenCalledTimes(1);
  });

  it.each<[string, RequestListener, string]>([
    ['内容被换过', (_q, r) => r.end(Buffer.alloc(BODY.length, 8)), 'checksum'],
    ['比说好的大', (_q, r) => r.end(Buffer.concat([BODY, BODY])), 'checksum'],
    ['只有一半', (_q, r) => r.end(BODY.subarray(9)), 'checksum'],
    ['跳去别的主机', (_q, r) => r.writeHead(302, { location: 'https://evil.example/x' }).end(), 'network'],
    ['找不到', (_q, r) => r.writeHead(404).end(), 'network'],
  ])('%s：报错，什么都不留下', async (_name, handler, error) => {
    const { s, view, model } = await setup(handler);
    expect(await s.act('download')).toMatchObject({ status: 'absent', error });
    expect(await readdir(app())).toEqual([]);
    expect(await s.open(model, 'en')).toEqual({ ok: false, error: 'not-downloaded' });
    expect(view.open).not.toHaveBeenCalled();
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

describe('T-MDL-82 打开、交回', () => {
  it('组件只交回改过的模型，正常放弃清除草稿，崩溃能拿到最后一份校验通过的副本', async () => {
    const { s, view, drafts, model, models } = await setup();
    const write = vi.spyOn(drafts, 'write');
    expect(await s.recordDraft()).toBe('clean');
    await s.act('download');
    await s.open(model, 'en');
    view.dirty.mockResolvedValueOnce(false);
    expect(await s.recordDraft()).toBe('clean');
    expect(view.collect).not.toHaveBeenCalled();
    const bytes = new TextEncoder().encode(JSON.stringify({ ...robotModel(), name: 'draft' }));
    view.collect.mockResolvedValue(bytes);
    const info = await s.recordDraft();
    if (!info || info === 'clean') throw new Error('no draft');
    expect(await s.recordDraft()).toEqual(info);
    expect(write).toHaveBeenCalledTimes(1);
    view.collect.mockResolvedValueOnce(Buffer.from('broken'));
    expect(await s.recordDraft()).toBeNull();
    expect(await drafts.list()).toEqual([]);
    expect(await models.list()).toHaveLength(1);
    view.open.mock.calls[0]![3]('crashed');
    expect(await drafts.list()).toEqual([info]);
    expect(await drafts.read(info.id)).toEqual({ kind: 'component', name: 'robot/1', model: bytes });
    await s.open(model, 'en');
    expect(await s.recordDraft()).toMatchObject({ kind: 'component' });
    s.leave();
    expect(await drafts.list()).toEqual([info]);
  });

  it('记录草稿与完成同时发起，组件一次只接收一个结果请求，完成仍取新的内容', async () => {
    const { s, view, model, models } = await setup();
    await s.act('download');
    await s.open(model, 'en');
    let answer!: (bytes: Uint8Array) => void;
    const pending = new Promise<Uint8Array>((resolve) => { answer = resolve; });
    const bytes = (name: string) => new TextEncoder().encode(JSON.stringify({ ...robotModel(), name }));
    view.collect.mockImplementationOnce(() => pending).mockResolvedValueOnce(bytes('final'));
    const recording = s.recordDraft();
    await vi.waitFor(() => expect(view.collect).toHaveBeenCalledTimes(1));
    const finishing = s.finish();
    await Promise.resolve();
    expect(view.collect).toHaveBeenCalledTimes(1);
    answer(bytes('recorded'));
    await recording;
    const result = await finishing;
    if (!result.ok) throw new Error('finish failed');
    expect(new Uint8Array((await models.read(result.model.id))!)).toEqual(bytes('final'));
  });

  it('每次打开前再校验；被改过就删掉、不打开', async () => {
    const { s, view, model } = await setup();
    await s.act('download');
    expect(await s.open(model, 'zh-CN')).toEqual({ ok: true });
    expect(view.open.mock.calls[0]![2]).toEqual({ lang: 'zh', name: 'robot/1' });
    expect(await s.open('0'.repeat(64), 'en')).toEqual({ ok: false, error: 'missing-model' });
    view.open.mockRejectedValueOnce(new Error('x'));
    expect(await s.open(model, 'en')).toEqual({ ok: false, error: 'failed' });
    await writeFile(join(app(), 'tool-1.0.0.zip'), Buffer.alloc(BODY.length, 9));
    expect(await s.open(model, 'en')).toEqual({ ok: false, error: 'checksum' });
    expect(view.open).toHaveBeenCalledTimes(2);
    expect(await s.state()).toMatchObject({ status: 'absent', error: 'checksum' });
  });

  it('交回来的照导入的规矩校验，存成新的一个，原来的不动；没开着时什么都不做', async () => {
    const { s, view, onCrashed, models, model } = await setup();
    expect(await s.finish()).toMatchObject({ ok: false, error: 'no-answer' });
    expect(await s.dirty()).toBe(false);
    await s.act('download');
    await s.open(model, 'en');
    expect(await s.finish()).toMatchObject({ ok: false, error: 'no-answer' });
    view.collect.mockResolvedValueOnce('too-large');
    expect(await s.finish()).toMatchObject({ ok: false, error: 'too-large' });
    view.collect.mockResolvedValueOnce(Buffer.from('not a model'));
    expect(await s.finish()).toMatchObject({ ok: false, error: 'not-json' });
    expect(await models.list()).toHaveLength(1);
    view.collect.mockResolvedValue(Buffer.from(JSON.stringify({ ...robotModel(), name: 'one' })));
    expect(await s.finish()).toMatchObject({ ok: true, created: true, model: { name: 'robot/1' } });
    expect(await s.finish()).toMatchObject({ ok: true, created: false });
    expect(await models.read(model)).not.toBeNull();
    view.open.mock.calls[0]![3]('crashed');
    expect(onCrashed).toHaveBeenCalledWith('crashed');
    expect(await s.dirty()).toBe(false);
  });

  it('没有带模块、或组件还没有发布时什么都没有', async () => {
    const at = '/x/packages/optional/fake/src/model-tool.ts';
    expect(discoverModelTool({})).toBeNull();
    expect(discoverModelTool({ [at]: tool })).toEqual({ id: 'fake', tool });
    expect(discoverModelTool({ [at]: { ...tool, download: null } })).toBeNull();
    expect(discoverModelTool({ [at]: { ...tool, download: { ...tool.download!, url: 'http://github.com/x' } } })).toBeNull();
    const none = new ModelToolService({ found: null, dir, log, models: new UserModelStore(dir, () => undefined), view: fakeView(), onChanged: vi.fn(), onCrashed: vi.fn() });
    expect(await none.state()).toBeNull();
    expect(await none.act('download')).toBeNull();
    expect(await none.open('0'.repeat(64), 'en')).toEqual({ ok: false, error: 'not-downloaded' });
  });
});

describe('T-MDL-83 组件看得到的地址', () => {
  it('网络拦截只放行它自己的来源和内存地址', () => {
    for (const ok of ['app://modeler/dist/bundle.js', 'blob:app://modeler/1', 'data:image/png;base64,AA']) expect(isModelToolRequestAllowed(ok), ok).toBe(true);
    for (const bad of ['app://renderer/index.html', 'blob:app://renderer/1', 'https://github.com/', 'http://127.0.0.1:5173/', 'ws://127.0.0.1:5173/', 'file:///C:/x', 'x']) expect(isModelToolRequestAllowed(bad), bad).toBe(false);
  });

  it('只供压缩包里的文件和四个往来地址；没开着、别的主机、不在要结果时都没有', async () => {
    const file = join(dir, 'c.zip');
    await writeFile(file, BODY);
    const files = await openZip(file);
    const current: ComponentSession = { files, model: Buffer.from('{}'), ready: vi.fn(), failed: vi.fn(), result: null };
    const ask = (url: string, init?: RequestInit, c: ComponentSession | null = current) => serveComponent(new Request(url, init), c);
    try {
      const script = await ask('app://modeler/lib/a.js');
      expect(script.headers.get('content-type')).toContain('javascript');
      expect(script.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
      expect(await (await ask('app://modeler/session/model')).text()).toBe('{}');
      for (const url of ['app://modeler/none.js', 'app://modeler/%2e%2e%2fx', 'app://modeler/%', 'app://renderer/lib/a.js']) expect((await ask(url)).status, url).toBe(404);
      expect((await ask('app://modeler/lib/a.js', undefined, null)).status).toBe(404);
      expect((await ask('app://modeler/lib/a.js', { method: 'PUT', body: 'x' })).status).toBe(405);
      const post = (path: string, body: string) => ask(`app://modeler/session/${path}`, { method: 'POST', body });
      expect((await post('result', 'x')).status).toBe(404);
      const result = (current.result = vi.fn());
      expect((await post('result', 'abc')).status).toBe(204);
      expect(Buffer.from(result.mock.calls[0]![0] as Uint8Array).toString()).toBe('abc');
      expect((await post('result', 'again')).status).toBe(404);
      await post('failed', 'why');
      expect(current.failed).toHaveBeenCalledWith('why');
    } finally {
      files.close();
    }
    expect(await readBody(new Request('app://modeler/x', { method: 'POST', body: 'abcd' }), 3)).toBe('too-large');
  });
});
