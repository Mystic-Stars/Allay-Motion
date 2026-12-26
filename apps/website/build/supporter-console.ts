import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';

// 独立入口，只由本机维护脚本调用。产物留在内存，不写到官网部署目录，也不开 Vite 开发服务器。
export async function buildConsole() {
  const result = await build({
    root: resolve(import.meta.dirname, '../src/supporter-console'),
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'error',
    plugins: [tailwindcss()],
    build: { write: false, target: 'es2023', modulePreload: false, assetsInlineLimit: 0 },
  });
  if (!('output' in result)) throw Error('构建管理台失败 / Console build failed');
  const assets = new Map<string, string | Uint8Array>();
  for (const item of result.output) {
    const url = item.fileName === 'index.html' ? '/' : '/' + item.fileName;
    assets.set(url, item.type === 'asset' ? item.source : item.code);
  }
  return assets;
}
