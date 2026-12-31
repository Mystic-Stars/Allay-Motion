import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMirror, pendingReleases } from '../../scripts/release-mirror/mirror';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const commit = 'a'.repeat(40);
const version = 'v1.1.0';
const old = 'v1.0.0';
const checksum = 'SHA256SUMS.txt';
const files = new Map<string, Buffer>(['arm64.dmg', 'x64.dmg', 'x64-setup.exe', 'x64-mac.zip'].map((suffix) =>
  [`Allay-Motion-1.1.0-${suffix}`, Buffer.from(suffix)] as const));
files.set(checksum, Buffer.from([...files].map(([name, bytes]) => `${sha(bytes)}  ${name}\n`).join('')));
const release = {
  tag_name: version, name: version, draft: false as const, prerelease: false as const,
  published_at: '2026-12-30T03:22:50Z', body: '说明（同样内容的 `*-mac.zip` 也一并提供）',
  assets: [...files].map(([name, b]) => ({ name, size: b.length, state: 'uploaded' as const, digest: 'sha256:' + sha(b) })),
};
const earlier = { ...release, tag_name: old, published_at: '2026-12-01T00:00:00Z' };
const json = (data: unknown, status = 200) => Response.json(data, { status });

let directory: string;
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'allay-mirror-')); });
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await rm(directory, { recursive: true, force: true });
});

function fakeServers() {
  const writes: string[] = [];
  const downloads: string[] = [];
  const assets: { id: number; name: string; size: number; digest: string }[] = [];
  const remote = { tag_name: version, target_commitish: commit, name: version, body: '说明', release_status: 'pre', assets };
  const state = { created: false, corrupt: '', source: structuredClone(release) };
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    expect(url.searchParams.has('access_token')).toBe(false);
    if (url.host === 'api.gitcode.com') {
      expect(headers.get('authorization')).toBe('Bearer test-token');
      if (url.pathname.endsWith('/latest')) return json(remote.release_status === 'latest' ? remote : { ...remote, tag_name: old, release_status: 'latest', assets: [] });
      if (url.pathname.endsWith('/tags/' + version)) return state.created ? json(remote) : json({}, 404);
      if (init.method === 'POST' || init.method === 'PATCH') {
        const data = JSON.parse(String(init.body)) as typeof remote;
        writes.push(data.release_status);
        if (init.method === 'POST') {
          expect(data.target_commitish).toBe(commit);
          expect(data.tag_name).toBe(version);
          state.created = true;
        }
        remote.release_status = data.release_status;
        expect(data.body).toBe('说明');
        return json(remote);
      }
      if (url.pathname.endsWith('/upload_url')) return json({ url: 'https://file.gitcode.com/' + url.searchParams.get('file_name'), headers: {} });
    }
    expect(headers.has('authorization')).toBe(false);
    if (url.host === 'api.github.com') {
      if (url.pathname.endsWith('/releases')) return json([state.source, earlier]);
      return json(state.source);
    }
    expect(url.host).toBe('github.com');
    const name = url.pathname.split('/').pop()!;
    downloads.push(name);
    const b = Buffer.from(files.get(name)!);
    if (name === state.corrupt) b.fill(0);
    return new Response(b, { headers: { 'Content-Length': String(b.length) } });
  });
  const put = (url: URL, options: https.RequestOptions, respond: (r: Readable) => void) => {
    expect(options.method).toBe('PUT');
    const name = url.pathname.slice(1);
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    Object.assign(stream, { setTimeout: () => stream });
    stream.on('data', (b) => chunks.push(b));
    stream.on('finish', () => {
      const b = Buffer.concat(chunks);
      writes.push(name);
      assets.push({ name, id: assets.length + 1, size: b.length, digest: 'sha256:' + sha(b) });
      respond(Object.assign(Readable.from([]), { statusCode: 200 }));
    });
    return stream;
  };
  vi.spyOn(https, 'request').mockImplementation(put as unknown as typeof https.request);
  return { state, downloads, writes, remote, run: createMirror('test-token', directory, async () => commit) };
}

describe('T-REL-MIRROR 独立发行版同步', () => {
  it('只传三份安装包和原始清单，确认后转正式版，重跑不重复', async () => {
    const { run, writes, downloads } = fakeServers();
    await run(false);
    expect(writes).toEqual(['pre', checksum, 'Allay-Motion-1.1.0-x64-setup.exe', 'Allay-Motion-1.1.0-arm64.dmg', 'Allay-Motion-1.1.0-x64.dmg', 'latest']);
    expect(downloads).toEqual(writes.slice(1, -1));
    await run(false);
    expect(writes).toHaveLength(6);
    expect(await readdir(directory)).toEqual([]);
  });

  it('未完成的上传只补缺失项，不把校验失败的版本设为最新', async () => {
    const { run, writes, state } = fakeServers();
    state.corrupt = 'Allay-Motion-1.1.0-arm64.dmg';
    await expect(run(false)).rejects.toThrow('校验失败');
    expect(writes).toEqual(['pre', checksum, 'Allay-Motion-1.1.0-x64-setup.exe']);
    expect(await readdir(directory)).toEqual([]);
    state.corrupt = '';
    await run(false);
    expect(writes).toHaveLength(6);
    expect(writes.at(-1)).toBe('latest');
  });

  it('不同提交、缺失的安装包、错误清单和检查模式都不写入', async () => {
    const { run, writes, state } = fakeServers();
    await expect(run(true)).rejects.toThrow('需要同步');
    await expect(createMirror('test-token', directory, async (host) => host === 'github.com' ? commit : 'b'.repeat(40))(false)).rejects.toThrow('提交不同');
    state.corrupt = checksum;
    await expect(run(false)).rejects.toThrow('清单摘要错误');
    state.source.assets.shift();
    await expect(run(false)).rejects.toThrow('缺少或重复');
    expect(writes).toEqual([]);
  });

  it('保留同名但摘要不一致的附件', async () => {
    const { run, writes, state, remote } = fakeServers();
    state.created = true;
    remote.assets.push({ id: 2, name: checksum, size: files.get(checksum)!.length, digest: 'sha256:' + 'a'.repeat(64) });
    await expect(run(false)).rejects.toThrow('冲突');
    expect(writes).toEqual([]);
  });

  it('停机后按发布时间追赶，忽略预发布和草稿，找不到起点时不回退', async () => {
    const between = { ...release, tag_name: 'v1.0.1', published_at: '2026-12-14T00:00:00Z' };
    vi.stubGlobal('fetch', async () => json([release, { ...between, draft: true }, { ...between, prerelease: true }, between, earlier]));
    expect((await pendingReleases(old, release)).map((r) => r.tag_name)).toEqual(['v1.0.1', version]);
    await expect(pendingReleases('v2.0.0', release)).rejects.toThrow('停止自动追赶');
  });
});
