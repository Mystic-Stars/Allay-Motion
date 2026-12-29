// CI 的压缩包和手动指定的副本同样要校验，测试只使用自己生成的字节。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifiedArchive } from '../../scripts/ffmpeg-archive';

const bytes = Buffer.from('test build');
const build = { asset: 'test.zip', sha256: createHash('sha256').update(bytes).digest('hex') };
const download = vi.fn(async (dest: string) => { writeFileSync(dest, bytes); });
let root: string;
let temp: string;
let cache: string;
let cached: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'allay-ffmpeg-verify-'));
  temp = join(root, 'download.zip');
  cache = join(root, 'cache');
  cached = join(cache, build.asset);
  download.mockClear();
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('T-EXP-1 固定 Windows FFmpeg 构建', () => {
  it('首次下载核验后保留原包，再取时即使上游已撤下也能使用', async () => {
    expect(await verifiedArchive(build, temp, download, undefined, cache)).toBe(temp);
    expect(download).toHaveBeenCalledExactlyOnceWith(temp);
    expect(readFileSync(cached)).toEqual(bytes);
    rmSync(temp);
    expect(await verifiedArchive(build, temp, download, undefined, cache)).toBe(cached);
    expect(download).toHaveBeenCalledTimes(1);
    expect(existsSync(temp)).toBe(false);
  });

  it('损坏的下载不能写入缓存，损坏的缓存不能交给解压器', async () => {
    download.mockImplementationOnce(async (file) => { writeFileSync(file, 'broken'); });
    await expect(verifiedArchive(build, temp, download, undefined, cache)).rejects.toThrow('SHA-256');
    expect(existsSync(cached)).toBe(false);
    mkdirSync(cache);
    writeFileSync(cached, 'corrupt');
    await expect(verifiedArchive(build, temp, download, undefined, cache)).rejects.toThrow('SHA-256');
    expect(download).toHaveBeenCalledOnce();
  });

  it('手动指定原包优先，错误时不会改用缓存，正确时不会覆盖缓存', async () => {
    mkdirSync(cache);
    writeFileSync(cached, bytes);
    const local = join(root, 'offline.zip');
    writeFileSync(local, 'wrong version');
    await expect(verifiedArchive(build, temp, download, local, cache)).rejects.toThrow('SHA-256');
    writeFileSync(local, bytes);
    writeFileSync(cached, 'old');
    expect(await verifiedArchive(build, temp, download, local, cache)).toBe(local);
    expect(readFileSync(cached, 'utf8')).toBe('old');
    expect(download).not.toHaveBeenCalled();
  });

  it('默认开发流程没有缓存目录，切换目标构建不能复用不同摘要', async () => {
    expect(await verifiedArchive(build, temp, download)).toBe(temp);
    expect(existsSync(cache)).toBe(false);
    mkdirSync(cache);
    writeFileSync(cached, bytes);
    await expect(verifiedArchive({ ...build, sha256: '0'.repeat(64) }, temp, download, undefined, cache)).rejects.toThrow('SHA-256');
  });
});
