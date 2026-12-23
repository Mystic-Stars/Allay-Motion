// SPDX-License-Identifier: GPL-3.0-or-later
// 从 Blockbench 官方固定标签的源码构建内嵌版。产出两个文件：组件包和对应源码包，最后打印大小和 SHA-256。
// 用法：node build.mjs --electron <electron 可执行文件> --out <文件夹> [--source <已有的源码>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const VERSION = '5.2.4';
const COMMIT = 'a9603c8f144de07ef2fad03102fe0ef648ff014e';
/** 对接或构建方式改了、Blockbench 版本没变时加一 */
const REVISION = 1;
const REPO = 'https://github.com/JannisX11/blockbench.git';
/** 参考模型的贴图：可能来自 Minecraft，不分发。其余是用不到的图 */
const DROPPED = /^assets\/(armor_stand|crafting_table|flower_pot|fox|hud|inventory_full|inventory_nine|item_frame|oak_shelf|player_skin|zombie|image_editor|plugins|splash_art|netlify-full-logo-dark)\.|^assets\/splash_art\//;

const here = import.meta.dirname;
const { values } = parseArgs({ options: { electron: { type: 'string' }, out: { type: 'string' }, source: { type: 'string' } } });
if (!values.electron || !values.out) throw new Error('--electron and --out are required');
const out = resolve(values.out);
const work = mkdtempSync(join(tmpdir(), 'bb-component-'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });

// ---- 源码 ----
let source = values.source && resolve(values.source);
if (!source) {
  source = join(work, 'source');
  git('-c', 'core.autocrlf=false', 'clone', '--quiet', '--depth', '1', '--branch', `v${VERSION}`, REPO, source);
}
if (git('-C', source, 'rev-parse', 'HEAD').trim() !== COMMIT) throw new Error('source is not the pinned commit');
if (git('-C', source, 'status', '--porcelain', '--untracked-files=no').trim()) throw new Error('source has local changes');
if (!existsSync(join(source, 'node_modules'))) execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: source, stdio: 'inherit', shell: process.platform === 'win32' });
const need = createRequire(join(source, 'package.json'));

// ---- 构建网页版：Vue 里执行动态代码的那一处换成查表 ----
const vue = join(source, 'node_modules/vue/dist/vue.min.js');
const vueText = readFileSync(vue, 'utf8');
if (!vueText.includes('globalThis.__bbRender(')) {
  if (vueText.split('return new Function(t)').length !== 2) throw new Error('unexpected Vue build');
  writeFileSync(vue, vueText.replace('return new Function(t)', 'return globalThis.__bbRender(t)'));
}
execFileSync(process.execPath, ['build.js', '--target=web'], { cwd: source, stdio: 'inherit' });

// ---- 页面 ----
const page = join(work, 'page');
mkdirSync(join(page, 'dist'), { recursive: true });
for (const dir of ['assets', 'css', 'font', 'icons']) cpSync(join(source, dir), join(page, dir), { recursive: true });
cpSync(join(source, 'lib/gif.worker.js'), join(page, 'lib/gif.worker.js'));
for (const file of ['favicon.png', 'LICENSE.MD']) cpSync(join(source, file), join(page, file));
for (const file of ['prelude.js', 'host.js', 'host.css']) cpSync(join(here, 'page', file), join(page, file));
cpSync(join(here, 'NOTICE.md'), join(page, 'NOTICE.md'));

// 内联事件属性换成编号，由一个监听统一转发
const handlers = [];
const REFERENCE = /onclick="displayReferenceObjects\.refmodels\.\$\{([^}]+)\}\.load\(\$\{([^}]+)\}\)"/g;
const number = (event, body) => {
  const i = handlers.findIndex((h) => h.event === event && h.body === body);
  return i < 0 ? handlers.push({ event, body }) - 1 : i;
};
const convert = (text) =>
  text
    // 单文件组件编译出来的写法：attrs: { onclick: "…" }
    .replace(/\bon(click|input|change):("(?:[^"\\\n]|\\.)*")/g, (_all, event, code) => `"data-bb-${event}":"${number(event, JSON.parse(code))}"`)
    .replace(REFERENCE, (_all, id, index) => `data-bb-ref="\${${id}}" data-bb-index="\${${index}}"`)
    .replace(/ on(click|input|change|load|error|mouse\w+|key\w+)=(\\?["'])((?:(?!\2)[^\n])*)\2/g, (all, event, quote, code) => {
      if (code.includes('${')) throw new Error(`inline handler not covered: ${all}`);
      return ` data-bb-${event}=${quote}${number(event, code.replace(/\\(["'])/g, '$1'))}${quote}`;
    });
writeFileSync(join(page, 'dist/bundle.js'), convert(readFileSync(join(source, 'dist/bundle.js'), 'utf8')).replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));
let count = 0;
const html = convert(readFileSync(join(source, 'index.html'), 'utf8'))
  .replace(/<script( type="module")?>([\s\S]*?)<\/script>/g, (_all, type = '', code) => {
    const file = `dist/inline-${count++}.js`;
    writeFileSync(join(page, file), code.replace("eval('[1].at(0)');", '[1].at(0);'));
    return `<script${type} src="${file}"></script>`;
  })
  .replace(/.*manifest\.webmanifest.*\n/, '')
  .replace('</head>', '\t<link rel="stylesheet" href="host.css">\n</head>')
  .replace('</body>', '\t<script type="module" src="host.js"></script>\n</body>');
const scripts = (first) => html.replace('<head>', `<head>\n\t<script src="${first}"></script><script src="prelude.js"></script><script src="dist/handlers.js"></script>`);
writeFileSync(join(page, 'index.html'), scripts('dist/render-table.js'));
writeFileSync(join(page, 'dist/handlers.js'), `(() => {
const handlers = [${handlers.map((h) => `function (event) { ${h.body} }`).join(',\n')}];
for (const type of ${JSON.stringify([...new Set(['click', ...handlers.map((h) => h.event)])])}) document.addEventListener(type, (event) => {
  const el = event.target.closest?.('[data-bb-' + type + ']');
  if (el) handlers[+el.getAttribute('data-bb-' + type)].call(el, event);
  const ref = type === 'click' && event.target.closest?.('[data-bb-ref]');
  if (ref) displayReferenceObjects.refmodels[ref.getAttribute('data-bb-ref')].load(+ref.getAttribute('data-bb-index'));
}, true);
})();
`);

// ---- 收集模板的渲染代码 ----
const ts = need('typescript');
const templates = [];
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(js|ts)$/.test(e.name) ? [join(dir, e.name)] : []));
/** 模板里拼进来的表达式只认这几种；多出别的就停下来，不猜 */
const part = (code) => {
  const key = /^tl\((['"`])([\w.]+)\1\)$/.exec(code);
  if (key) return { tl: key[2] };
  const text = /^(['"])([\w ]*)\1$/.exec(code);
  if (text) return { text: text[2] };
  const platform = /^tl\((?:Blockbench\.platform == 'darwin'|isMac) \? '([\w.]+)' : '([\w.]+)'\)$/.exec(code);
  if (platform) return { mac: platform[1], other: platform[2] };
  throw new Error(`template expression not covered: ${code}`);
};
for (const file of walk(join(source, 'js'))) {
  const tree = ts.createSourceFile(file, readFileSync(file, 'utf8').replaceAll('\r\n', '\n'), ts.ScriptTarget.Latest, true);
  (function visit(node) {
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'template') {
      const value = node.initializer;
      if (ts.isStringLiteralLike(value)) templates.push([value.text]);
      else if (ts.isTemplateExpression(value)) templates.push([value.head.text, ...value.templateSpans.flatMap((s) => [part(s.expression.getText()), s.literal.text])]);
    }
    ts.forEachChild(node, visit);
  })(tree);
}
writeFileSync(join(work, 'templates.json'), JSON.stringify(templates));
writeFileSync(join(page, 'harvest.js'), 'globalThis.__bbTable = new Map(); globalThis.__bbSeen = new Set();');
writeFileSync(join(page, 'harvest-2.js'), 'globalThis.__bbRender = (code) => { __bbSeen.add(code); return new Function(code); };');
writeFileSync(join(page, 'harvest.html'), scripts('harvest.js').replace('<script src="dist/handlers.js">', '<script src="harvest-2.js"></script><script src="dist/handlers.js">').replace(/.*src="host\.js".*\n/, ''));
execFileSync(resolve(values.electron), [join(here, 'harvest.cjs'), page, join(work, 'templates.json'), join(work, 'codes.json')], { stdio: 'inherit' });
for (const file of ['harvest.js', 'harvest-2.js', 'harvest.html']) rmSync(join(page, file));
const codes = JSON.parse(readFileSync(join(work, 'codes.json'), 'utf8')).sort();
if (codes.length < templates.length) throw new Error('some templates were not compiled');
writeFileSync(join(page, 'dist/render-table.js'), `globalThis.__bbTable = new Map([\n${codes.map((c) => `[${JSON.stringify(c)}, function () { ${c} }]`).join(',\n')}\n]);\n`);
const name = `blockbench-embedded-${VERSION}-r${REVISION}`;
writeFileSync(join(page, 'component.json'), `${JSON.stringify({ name: 'Blockbench', version: VERSION, revision: REVISION, repository: REPO, commit: COMMIT, license: 'GPL-3.0-or-later' }, null, 2)}\n`);

// ---- 打包：同样的输入得到同样的文件 ----
const JSZip = need('jszip');
const date = new Date('2026-01-01T00:00:00Z');
async function pack(file, entries) {
  const zip = new JSZip();
  for (const [path, data] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) zip.file(path, data, { date, createFolders: false });
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, file), bytes);
  return { file, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
const files = (root, prefix = '') => readdirSync(join(root, prefix), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(root, `${prefix}${e.name}/`) : [[`${prefix}${e.name}`, readFileSync(join(root, prefix, e.name))]]));
const component = await pack(`${name}.zip`, files(page).filter(([path]) => !DROPPED.test(path)));
const tracked = git('-C', source, 'ls-tree', '-r', '--name-only', '-z', COMMIT).split('\0').filter(Boolean);
const original = tracked.filter((path) => !DROPPED.test(path)).map((path) => [`blockbench/${path}`, execFileSync('git', ['-C', source, 'cat-file', 'blob', `${COMMIT}:${path}`], { maxBuffer: 1 << 28 })]);
const sources = await pack(`${name}-source.zip`, [...original, ...files(here).map(([path, data]) => [`component/${path}`, data])]);
rmSync(work, { recursive: true, force: true });
console.log(JSON.stringify({ component, sources, templates: templates.length, compiled: codes.length, handlers: handlers.length }, null, 2));
