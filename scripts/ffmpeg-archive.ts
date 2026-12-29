// 下载、手动指定与 CI 缓存走同一个校验。CI 只缓存原始 ZIP，不能直接拿已解压的程序运行。
import { createHash } from 'node:crypto';
import { constants, copyFileSync, createReadStream, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

export async function verifiedArchive(
  build: { readonly asset: string; readonly sha256: string },
  temporary: string,
  download: (dest: string) => Promise<void>,
  local?: string,
  cacheDir?: string,
): Promise<string> {
  const cached = cacheDir && !local ? join(cacheDir, build.asset) : undefined;
  const source = local ? resolve(local) : cached && existsSync(cached) ? cached : undefined;
  const file = source ?? temporary;
  if (!source) await download(temporary);
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  const actual = hash.digest('hex');
  if (actual !== build.sha256) throw new Error(`SHA-256 不符：期望 ${build.sha256}，实际 ${actual}`);
  if (!source && cached && cacheDir) {
    mkdirSync(cacheDir, { recursive: true });
    copyFileSync(file, cached, constants.COPYFILE_EXCL);
  }
  if (source && cached) console.log('[ffmpeg:fetch] 已核对缓存中原始 ZIP 的 SHA-256。');
  return file;
}
