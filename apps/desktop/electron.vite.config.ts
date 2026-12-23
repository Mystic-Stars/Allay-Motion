import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { build } from 'esbuild';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'electron-vite';
import { splashPages } from './src/splash/vite-plugin';

// 主进程和 preload 把依赖全部打进包里（externalizeDeps: false），
// 安装包里因此不需要 node_modules；sandbox 下的 preload 也必须是单文件 CJS。
export default defineConfig({
  main: {
    // 每个桥单独打成无外部依赖的 Node 脚本，不能引用 Electron 或依赖 RunAsNode。
    plugins: [{
      name: 'local-service-bridges',
      async generateBundle() {
        const root = resolve(import.meta.dirname, '../../packages/optional');
        if (!existsSync(root)) return;
        for (const id of readdirSync(root)) {
          const file = resolve(root, id, 'src/stdio.ts');
          if (!/^[a-z][a-z0-9-]{0,31}$/.test(id) || !existsSync(file)) continue;
          this.addWatchFile(file);
          const bundle = await build({ entryPoints: [file], platform: 'node', target: 'node24', format: 'cjs', bundle: true, write: false });
          this.emitFile({ type: 'asset', fileName: `bridges/${id}.cjs`, source: bundle.outputFiles[0]!.contents });
        }
      },
    }, {
      // 光影的 OpenGL 进程单独打成一个文件，旁边放 koffi 的原生模块。koffi 自己会在 node_modules 里找，安装包里没有那个目录
      name: 'gl-host',
      async generateBundle() {
        const koffi = createRequire(realpathSync(resolve(import.meta.dirname, 'node_modules/koffi/package.json')));
        const entry = resolve(import.meta.dirname, 'src/gl-host/index.ts');
        const bundle = await build({
          entryPoints: [entry], platform: 'node', target: 'node24', format: 'cjs', bundle: true, write: false, metafile: true, legalComments: 'none',
          plugins: [{ name: 'koffi', setup: (b) => { b.onResolve({ filter: /^koffi$/ }, () => ({ path: './koffi.node', external: true })); } }],
        });
        for (const file of Object.keys(bundle.metafile.inputs)) if (!file.includes('node_modules')) this.addWatchFile(resolve(file));
        this.emitFile({ type: 'asset', fileName: 'gl-host.cjs', source: bundle.outputFiles[0]!.contents });
        // 只有 64 位 Windows 用得到
        if (process.platform === 'win32' && process.arch === 'x64') this.emitFile({ type: 'asset', fileName: 'koffi.node', source: readFileSync(resolve(dirname(koffi.resolve('@koromix/koffi-win32-x64')), 'win32_x64/koffi.node')) });
      },
    }],
    build: {
      externalizeDeps: false,
      outDir: 'out/main',
      rollupOptions: { input: { index: resolve(import.meta.dirname, 'src/main/index.ts') } },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      outDir: 'out/preload',
      rollupOptions: {
        input: { index: resolve(import.meta.dirname, 'src/preload/index.ts') },
        output: { format: 'cjs' },
      },
    },
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    // 启动画面的静态页面（docs/07-allay-mascot.md 7.6 C）随渲染进程一起构建
    plugins: [tailwindcss(), splashPages(resolve(import.meta.dirname, '../..'))],
    // 引擎 Worker 是 module worker（02-engine.md 2.2），three 体积大，需要 ES 格式才能分块
    worker: { format: 'es' },
    // 不用 @vitejs/plugin-react：它的 Fast Refresh 需要内联脚本，而 1.6 第 2 条的 CSP 不允许。
    // JSX 由 Vite 内置的转换按 tsconfig 的 react-jsx 处理；开发时改动走整页刷新。
    build: {
      outDir: 'out/renderer',
      // CSP 的 font-src 只允许 'self'，不要把字体等资源内联成 data: URI
      assetsInlineLimit: 0,
      // 代码窗口（docs/animation-editor.md 6.11）是第二个页面，同一份 CSP、同一个 app:// 协议
      rollupOptions: { input: { index: resolve(import.meta.dirname, 'src/renderer/index.html'), code: resolve(import.meta.dirname, 'src/renderer/code.html') } },
    },
    server: { port: 5173, strictPort: true, host: 'localhost' },
  },
});
