// 假的内嵌建模组件（docs/model-editor.md 第 6 节）：现场打一个小 zip，用本机假服务供下载。
// 页面照真组件的约定和宿主往来，另外把隔离该拦的几样都试一遍，结果放在标题里
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildZip } from '../unit/helpers/resource-fixtures';

const PAGE = `<!doctype html><title>?</title><input id="name"><script src="page.js"></script>`;
const SCRIPT = `
const post = (path, body) => fetch('/session/' + path, { method: 'POST', body });
const fails = (work) => Promise.resolve().then(work).then(() => false, () => true);
let model, dirty = false;
window.modelHost = { dirty: () => dirty, finish: async () => (await post('result', window.broken ? 'broken' : JSON.stringify(model))).ok };
window.change = (name) => { model.name = name; dirty = true; };
(async () => {
  model = await (await fetch('/session/model')).json();
  const probe = {
    bridge: typeof window.allay, node: typeof window.require + typeof window.process,
    network: await fails(() => fetch('http://127.0.0.1:' + new URLSearchParams('__QUERY__').get('port') + '/leak', { mode: 'no-cors' })),
    app: await fails(() => fetch('app://renderer/index.html', { mode: 'no-cors' })),
    evaluated: await fails(() => eval('1')),
    popup: window.open('app://modeler/index.html') === null,
    camera: await fails(() => navigator.mediaDevices.getUserMedia({ video: true })),
    unknown: (await fetch('/../component.json')).status,
  };
  window.probe = probe;
  await post('ready', '');
})().catch((error) => post('failed', String(error)));
`;

export async function startFakeModeler(real?: Uint8Array) {
  let zip = real ?? new Uint8Array();
  const requests: string[] = [];
  let broken = false;
  const server = createServer((req, res) => {
    requests.push(req.url ?? '');
    res.end(broken ? Buffer.alloc(zip.byteLength, 1) : zip);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  zip = real ?? buildZip([
    { name: 'index.html', data: Buffer.from(PAGE) },
    { name: 'page.js', data: Buffer.from(SCRIPT.replace('__QUERY__', `port=${port}`)) },
  ]);
  return {
    requests,
    breakDownloads: (value: boolean) => void (broken = value),
    env: { ALLAY_E2E_MODEL_TOOL: JSON.stringify({ origin: `http://127.0.0.1:${port}`, size: zip.byteLength, sha256: createHash('sha256').update(zip).digest('hex') }) },
    close: () => server.close(),
  };
}
