// 正式发行版单向同步。只接受固定仓库和已存在的标签，脚本不推送 Git 引用。
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm, statfs, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { createGitcodeUploader, paced } from '../gitcode-uploader.mjs';

const repo = 'Mystic-Stars/Allay-Motion';
const sums = 'SHA256SUMS.txt';
const MiB = 1024 * 1024;
const tag = z.string().regex(/^v\d{1,5}\.\d{1,5}\.\d{1,5}$/);
const asset = z.object({
  name: z.string(), size: z.number().int().positive().max(1024 * MiB),
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});
const githubRelease = z.object({
  tag_name: tag, draft: z.literal(false), prerelease: z.literal(false),
  name: z.string().nullish(), body: z.string().nullish(), published_at: z.iso.datetime(),
  assets: z.array(asset.extend({ state: z.literal('uploaded') })),
});
const gitcodeRelease = z.object({
  tag_name: tag, name: z.string(), body: z.string().nullish(), release_status: z.string(),
  target_commitish: z.string().regex(/^[a-f0-9]{40}$/),
  assets: z.array(z.object({ name: z.string(), id: z.number().nullish(), size: z.number().nullish(), digest: z.string().nullish() })),
});
type Source = z.infer<typeof githubRelease>;
type Dest = z.infer<typeof gitcodeRelease>;
type Asset = z.infer<typeof asset>;

function requiredAssets(release: Source): Asset[] {
  const prefix = `Allay-Motion-${release.tag_name.slice(1)}-`;
  return [sums, prefix + 'x64-setup.exe', prefix + 'arm64.dmg', prefix + 'x64.dmg'].map((name) => {
    const found = release.assets.filter((a) => a.name === name);
    if (found.length !== 1) throw new Error(`GitHub 缺少或重复附件 ${name}`);
    return found[0]!;
  });
}

function missingAssets(dest: Dest | null, files: Asset[]): Asset[] {
  return files.filter((file) => {
    const found = dest?.assets.filter((a) => a.id != null && a.name === file.name);
    if (!found?.length) return true;
    if (found.length !== 1 || found[0]!.size !== file.size || found[0]!.digest !== file.digest) {
      throw new Error(`GitCode 的 ${file.name} 重复或内容冲突，保留原件`);
    }
    return false;
  });
}

async function github(path: string): Promise<unknown> {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases${path}`, {
    signal: AbortSignal.timeout(30_000), redirect: 'error', headers: { 'User-Agent': 'Allay-Motion-Release-Mirror' },
  });
  if (!response.ok) throw new Error(`GitHub Release API HTTP ${response.status}`);
  return response.json();
}

/** 停机期间可能有多次发布。只追赶上一个正式版以后的版本，禁止回退或补发早期历史。 */
export async function pendingReleases(previous: string, latest: Source): Promise<Source[]> {
  if (previous === latest.tag_name) return [latest];
  const result = [latest];
  const row = z.object({ tag_name: z.string(), draft: z.boolean(), prerelease: z.boolean(), published_at: z.string().nullable() });
  for (let page = 1; page <= 5; page++) {
    const entries = z.array(row.passthrough()).parse(await github(`?per_page=100&page=${page}`));
    for (const item of entries) {
      if (item.draft || item.prerelease || !item.published_at) continue;
      if (item.tag_name === previous) {
        if (item.published_at >= latest.published_at) throw new Error('拒绝回退 GitCode 最新版本');
        const previousDate = item.published_at;
        return result.filter((r) => r.published_at > previousDate).sort((a, b) => a.published_at.localeCompare(b.published_at));
      }
      if (item.published_at < latest.published_at && tag.safeParse(item.tag_name).success) result.push(githubRelease.parse(item));
    }
    if (entries.length < 100) break;
  }
  throw new Error('无法确认 GitCode 上一个正式版，停止自动追赶');
}

async function tagCommit(host: string, version: string) {
  const ref = 'refs/tags/' + tag.parse(version);
  const { stdout } = await promisify(execFile)('git', ['ls-remote', `https://${host}/${repo}.git`, ref, ref + '^{}'], {
    timeout: 30_000, env: { PATH: process.env.PATH, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' },
  });
  const refs = new Map(stdout.trim().split('\n').map((line) => {
    const [sha, name] = line.trim().split(/\s+/);
    return [name, sha];
  }));
  const commit = refs.get(ref + '^{}') ?? refs.get(ref);
  if (!commit) throw new Error(`${host} 尚无 ${version}，等待下轮检查`);
  return z.string().regex(/^[0-9a-f]{40}$/).parse(commit);
}

async function download(version: string, file: Asset, timeout: number) {
  const url = `https://github.com/${repo}/releases/download/${version}/${file.name}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) !== file.size) {
    throw new Error(`${file.name} 下载失败或大小不符，HTTP ${response.status}`);
  }
  return response;
}

async function manifest(version: string, files: Asset[]) {
  const list = files[0]!;
  if (list.size > 65536) throw new Error('校验清单过大');
  const bytes = Buffer.from(await (await download(version, list, 30_000)).arrayBuffer());
  if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== list.digest) throw new Error('校验清单摘要错误');
  const lines = bytes.toString('utf8').trim().split(/\r?\n/);
  for (const item of files.slice(1)) {
    const hashes = lines.map((l) => /^([0-9a-f]{64})\s+\*?([\w.-]+)$/.exec(l)).filter((m) => m?.[2] === item.name);
    if (hashes.length !== 1 || 'sha256:' + hashes[0]![1] !== item.digest) throw new Error(`${item.name} 与校验清单不符`);
  }
  return bytes;
}

async function saveInstaller(version: string, file: Asset, path: string) {
  const space = await statfs(dirname(path), { bigint: true });
  if (space.bavail * space.bsize < BigInt(file.size + 5 * 1024 * MiB)) throw new Error('可用空间不足，保留 5 GiB');
  const response = await download(version, file, 35 * 60_000);
  const hash = createHash('sha256');
  let size = 0;
  async function* verified() {
    for await (const chunk of paced(response.body, MiB)) {
      size += chunk.length;
      if (size > file.size) throw new Error('安装包超过预期大小');
      hash.update(chunk);
      yield chunk;
    }
  }
  await pipeline(verified(), createWriteStream(path, { flags: 'wx', mode: 0o600 }));
  if (size !== file.size || 'sha256:' + hash.digest('hex') !== file.digest) throw new Error(`${file.name} 校验失败`);
}

export function createMirror(token: string, cache: string, lookup = tagCommit) {
  const client = createGitcodeUploader({
    gitcodeRepo: repo, gitcodeToken: token, bearer: true, uploadBytesPerSecond: 256 * 1024,
    uploadAttempts: 2, uploadIdleMs: 90_000,
  });
  const latestDest = async () => gitcodeRelease.parse(await client.readJson(await client.gc('/releases/latest'), '读取 GitCode 最新版'));
  const readDest = async (version: string) => gitcodeRelease.nullable().parse(await client.gitcodeRelease(version));
  const latestSource = async () => githubRelease.parse(await github('/latest'));
  async function sync(source: Source, previous: string, checkOnly: boolean) {
    const version = source.tag_name;
    const commit = await lookup('github.com', version);
    if (commit !== await lookup('gitcode.com', version)) throw new Error(`${version} 两端提交不同，停止同步`);
    const files = requiredAssets(source);
    const current = await readDest(version);
    const validate = (dest: Dest | null) => {
      if (dest && (dest.tag_name !== version || dest.target_commitish !== commit)) throw new Error('发行版指向意外的提交');
      return missingAssets(dest, files);
    };
    const missing = validate(current);
    const name = source.name || version;
    const body = (source.body || '').replace('（同样内容的 `*-mac.zip` 也一并提供）', '').trim();
    if (!body) throw new Error('GitHub 发行说明为空');
    if (checkOnly) await manifest(version, files);
    if (current?.release_status === 'latest' && !missing.length && current.name === name && current.body?.trim() === body) {
      console.log(`${version} 已一致，三个安装包及校验清单无需上传`);
      return;
    }
    if (checkOnly) throw new Error(`${version} 需要同步，缺少 ${missing.length} 个附件`);
    const bytes = await manifest(version, files);
    if (!current) {
      const result = await client.gc('/releases', 'POST', {
        tag_name: version, target_commitish: commit, name, body, release_status: 'pre',
      });
      if (!result.ok) throw new Error(`创建 GitCode 预发布失败 HTTP ${result.status}`);
      const created = await readDest(version);
      if (created?.release_status !== 'pre') throw new Error('未确认预发布状态');
      validate(created);
    }
    const path = join(cache, 'payload');
    for (const item of missing) {
      const before = await readDest(version);
      if (!before) throw new Error('GitCode 发行版已消失');
      if (!validate(before).includes(item)) continue;
      try {
        if (item.name === sums) await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
        else await saveInstaller(version, item, path);
        await client.uploadFile(version, item, path);
      } finally {
        await rm(path, { force: true });
      }
    }
    const ready = await readDest(version);
    if (!ready || validate(ready).length) throw new Error('附件未齐，暂不标记最新版');
    const upstream = githubRelease.parse(await github('/tags/' + version));
    if (upstream.tag_name !== version || assetsChanged(upstream, files) ||
        await lookup('github.com', version) !== commit || await lookup('gitcode.com', version) !== commit) {
      throw new Error('传输期间标签或附件发生变化');
    }
    const live = await latestDest();
    if (live.tag_name !== previous && live.tag_name !== version) throw new Error('同步期间最新版本被更改');
    const result = await client.gc('/releases/' + version, 'PATCH', { name, body, release_status: 'latest' });
    if (!result.ok) throw new Error(`更新 GitCode 正式版失败 HTTP ${result.status}`);
    const final = await latestDest();
    if (final.release_status !== 'latest' || validate(final).length) throw new Error('GitCode 最新版回读失败');
    console.log(`${version} 已同步并回读核验`);
  }
  return async (checkOnly: boolean) => {
    const latest = await latestSource();
    let previous = (await latestDest()).tag_name;
    if (!checkOnly) await rm(join(cache, 'payload'), { force: true });
    for (const source of await pendingReleases(previous, latest)) {
      await sync(source, previous, checkOnly);
      previous = source.tag_name;
    }
  };
}

function assetsChanged(source: Source, expected: Asset[]) {
  return requiredAssets(source).some((a, i) => a.digest !== expected[i]?.digest || a.size !== expected[i]?.size);
}
