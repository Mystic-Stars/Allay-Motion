import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { createMirror } from './mirror';

async function main() {
  const mode = z.enum(['--check', '--sync']).parse(process.argv[2]);
  const directory = z.string().startsWith('/').parse(process.env.CREDENTIALS_DIRECTORY);
  const token = z.string().trim().regex(/^[!-~]{12,512}$/).parse(await readFile(join(directory, 'gitcode.token'), 'utf8'));
  const cache = z.literal('/var/cache/allay-release-sync').parse(process.env.CACHE_DIRECTORY);
  await createMirror(token, cache)(mode === '--check');
}

// 不打印带令牌的请求、原始响应或预签名上传链接。
main().catch((error: unknown) => {
  const detail = error instanceof Error && error.constructor === Error && !/https?:|token|authorization/i.test(error.message)
    ? error.message : '网络、凭据或平台响应异常';
  console.error('发行版同步失败', detail);
  process.exitCode = 1;
});
