// SPDX-License-Identifier: GPL-3.0-or-later
// 构建时用：在断网、隐藏的窗口里跑一遍网页版，收集 Vue 编译出来的渲染代码。只有这一步允许 eval，产物里没有。
// 用法：electron harvest.cjs <页面文件夹> <templates.json> <输出.json>
const { app, BrowserWindow, protocol, session } = require('electron');
const { readFile, writeFile, mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { extname, join, normalize, sep } = require('node:path');

const [root, templates, output] = process.argv.slice(-3);
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
setTimeout(() => app.exit(2), 50_000);

async function harvest(lang) {
  const ses = session.fromPartition(`harvest-${lang}`);
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(app|blob|data):/.test(d.url) }));
  ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  ses.protocol.handle('app', async (request) => {
    const file = normalize(join(root, decodeURIComponent(new URL(request.url).pathname)));
    if (!file.startsWith(normalize(root) + sep)) return new Response(null, { status: 403 });
    return readFile(file).then((data) => new Response(data, { headers: { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' } }), () => new Response(null, { status: 404 }));
  });
  const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  win.webContents.setAudioMuted(true);
  await win.loadURL(`app://modeler/harvest.html?lang=${lang}`);
  const run = (code) => win.webContents.executeJavaScript(code);
  for (let i = 0; i < 100 && !(await run('!!globalThis.Blockbench?.setup_successful')); i++) await new Promise((done) => setTimeout(done, 100));
  const list = JSON.parse(await readFile(templates, 'utf8'));
  // 每段模板是文字和表达式相间的一串；表达式只有取文案的几种（build.mjs 里核对过）
  const codes = await run(`(async () => {
    const isMac = Blockbench.platform == 'darwin';
    const value = (e) => 'tl' in e ? tl(e.tl) : 'text' in e ? e.text : tl(Blockbench.platform == 'darwin' ? e.mac : e.other);
    for (const t of ${JSON.stringify(list)}) Vue.compile(t.map((p) => typeof p === 'string' ? p : value(p)).join(''));
    for (const id of ['free', 'bedrock', 'java_block', 'skin']) {
      if (!Formats[id]) continue;
      setupProject(id);
      // 大纲里有东西才会编译它那一行的模板
      const group = new Group({ name: 'g' }).init();
      const cube = new Cube({ name: 'c', to: [1, 1, 1] }).addTo(group).init();
      cube.select();
      for (const mode in Modes.options) {
        try { if (Condition(Modes.options[mode].condition)) Modes.options[mode].select(); } catch {}
        await new Promise((done) => setTimeout(done, 60));
      }
    }
    return [...__bbSeen];
  })()`);
  win.destroy();
  return codes;
}

app.whenReady().then(async () => {
  app.setPath('userData', await mkdtemp(join(tmpdir(), 'bb-harvest-')));
  const codes = new Set();
  for (const lang of ['en', 'zh']) for (const code of await harvest(lang)) codes.add(code);
  await writeFile(output, JSON.stringify([...codes]));
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
app.on('window-all-closed', () => undefined);
