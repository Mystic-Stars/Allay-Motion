import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdminError, Stage } from './client';
import { FileError } from './local-files';
import { Operation } from './protocol';
import { management } from './service';

const mime = new Map([
  ['/', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
]);
const policy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function json(res: ServerResponse, status: number, payload: object) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(payload));
}

async function readOperation(req: IncomingMessage) {
  const max = 2048;
  if (Number(req.headers['content-length']) > max) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > max) return null;
      chunks.push(chunk);
    }
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return Operation.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

// 只在随机 IPv4 回环端口监听。静态资源在内存中按构建产物精确匹配，不能映射到任意路径。
export async function listenConsole(assets: ReadonlyMap<string, string | Uint8Array>, execute: ReturnType<typeof management>) {
  const token = randomBytes(32).toString('base64url');
  const expected = Buffer.from('Bearer ' + token);
  let busy = false;
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    const host = '127.0.0.1:' + req.socket.localPort;
    const origin = 'http://' + host;
    const { headers, method, url } = req;
    const reject = (status: number) => json(res, status, { error: status === 403 ? 'unauthorized' : 'invalid_request' });
    if (headers.host !== host || req.headersDistinct.host?.length !== 1 || (headers.origin !== undefined && headers.origin !== origin))
      return reject(403);
    if (method === 'GET' && url && assets.has(url)) {
      const contentType = mime.get(url === '/' ? url : extname(url));
      if (!contentType) return reject(404);
      res.writeHead(200, { 'Content-Type': contentType }).end(assets.get(url));
      return;
    }
    if (url !== '/api') return reject(404);
    if (method !== 'POST') return reject(405);
    const auth = Buffer.from(headers.authorization ?? '');
    if (
      headers.origin !== origin ||
      auth.length !== expected.length ||
      !timingSafeEqual(auth, expected) ||
      req.headersDistinct.authorization?.length !== 1 ||
      (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')
    )
      return reject(403);
    if (headers['content-type'] !== 'application/json' || req.headersDistinct['content-type']?.length !== 1) return reject(415);
    const op = await readOperation(req);
    if (!op) return reject(400);
    if (busy) return json(res, 409, { error: 'busy' });
    busy = true;
    try {
      json(res, 200, await execute(op));
    } catch (error) {
      // 永不回显异常内容、文件或用户输入。
      json(res, 502, { error: error instanceof AdminError || error instanceof FileError ? error.code : 'unavailable' });
    } finally {
      busy = false;
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error();
  return { server, url: 'http://127.0.0.1:' + address.port + '/#' + token };
}

async function main() {
  const stage = Stage.parse(process.argv[2]);
  const { buildConsole } = await import('../../apps/website/build/supporter-console');
  const { server, url } = await listenConsole(await buildConsole(), management(stage));
  console.log('本机管理台 / Local console · ' + stage + ' · Ctrl+C ' + '退出 / stop');
  // 仅在交互终端显示带片段的临时地址。无交互时不能把令牌写进重定向日志。
  if (process.stdout.isTTY) process.stdout.write(url + '\n');
  if (process.argv.includes('--manual')) {
    if (!process.stdout.isTTY) {
      server.close();
      throw Error();
    }
    return;
  }
  const [program, ...args] =
    process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler'] : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
  const child = spawn(program!, [...args, url], { shell: false, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {
    console.error('无法自动打开浏览器，请在终端内使用 --manual / Use --manual in a terminal.');
    if (!process.stdout.isTTY) server.close();
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error('请核对环境与构建配置 / Check console configuration: local | staging | production [--manual]');
    process.exitCode = 1;
  });
}
