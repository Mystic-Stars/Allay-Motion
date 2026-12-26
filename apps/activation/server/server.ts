import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import worker, { SupporterLedger } from '../src/worker';
import { origins, type Config } from './config';
import { openLedger } from './storage';

// 与原 Worker 的 IP 和资格摘要限流使用同一组键。按首次访问的顺序清理过期项，满载时拒绝新键。
export class Limiter {
  private readonly windows = new Map<string, { expires: number; count: number }>();

  async limit({ key }: { key: string }) {
    const now = performance.now();
    for (const [name, window] of this.windows) {
      if (window.expires > now) break;
      this.windows.delete(name);
    }
    let window = this.windows.get(key);
    if (!window) {
      if (this.windows.size >= 20_000) return { success: false };
      window = { expires: now + 60_000, count: 0 };
      this.windows.set(key, window);
    }
    return { success: ++window.count <= 30 };
  }
}

// 让 Worker 在读流时按各自接口的字节上限截断。提前取消时保留套接字，以便写回错误状态。
function requestBody(req: IncomingMessage) {
  const iterator: AsyncIterator<Uint8Array> = req.iterator({ destroyOnReturn: false });
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await iterator.next();
      if (chunk.done) controller.close();
      else controller.enqueue(chunk.value);
    },
    async cancel() {
      await iterator.return?.();
    },
  }, { highWaterMark: 0 });
}

function reply(status: number, message: string) {
  return Response.json({ status: message }, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

function handler(config: Config, db: Awaited<ReturnType<typeof openLedger>>) {
  const origin = origins[config.ACTIVATION_STAGE];
  const env: Parameters<typeof worker.fetch>[1] = {
    ...db.secrets,
    LEDGER: { getByName: () => ledger },
    LIMITER: new Limiter(),
  };
  const ledger = new SupporterLedger({ storage: db.storage }, env);

  return async (req: IncomingMessage) => {
    if (req.socket.remoteAddress !== '127.0.0.1') return reply(403, 'forbidden');
    const { method, url = '' } = req;
    if (method === 'GET' && url === '/healthz') {
      db.check();
      return reply(200, 'ok');
    }
    if (!url.startsWith('/') || url.startsWith('//') || url.includes('\\') || url.includes('#')) return reply(400, 'invalid_request');
    if (method !== 'POST' && method !== 'OPTIONS' && method !== 'GET' && method !== 'HEAD') return reply(405, 'method_not_allowed');

    // 仅同机反代可以覆盖 X-Real-IP。直接连回环的迁移工具计入本机配额。忽略 Host、CF-*、X-Forwarded-*。
    const forwarded = config.ACTIVATION_STAGE === 'local' ? undefined : req.headers['x-real-ip'];
    const ip = forwarded ?? req.socket.remoteAddress;
    if (typeof ip !== 'string' || !isIP(ip) || ip.includes('%')) return reply(400, 'invalid_request');
    const headers = new Headers({ 'cf-connecting-ip': ip });
    for (const name of ['origin', 'content-type', 'content-length', 'x-admin-signature']) {
      const values = req.headersDistinct[name];
      if (values && values.length !== 1) return reply(400, 'invalid_request');
      if (values?.[0] !== undefined) headers.set(name, values[0]);
    }
    const payload = method === 'POST' ? { body: requestBody(req), duplex: 'half' } : {};
    return worker.fetch(new Request(origin + url, { method, headers, ...payload }), env);
  };
}

async function respond(req: IncomingMessage, res: ServerResponse, handle: ReturnType<typeof handler>) {
  const result = await handle(req).catch(() => reply(503, 'unavailable'));
  if (!req.complete || (req.method === 'POST' && !req.readableEnded)) res.shouldKeepAlive = false;
  result.headers.forEach((value, name) => res.setHeader(name, value));
  res.statusCode = result.status;
  res.end(Buffer.from(await result.arrayBuffer()));
}

export async function startServer(config: Config) {
  const db = await openLedger(config);
  const handle = handler(config, db);
  const pending = new Set<Promise<void>>();
  const server = createServer({
    maxHeaderSize: 16 * 1024,
    headersTimeout: 10_000,
    requestTimeout: 30_000,
    connectionsCheckingInterval: 1000,
  }, (req, res) => {
    const task = respond(req, res, handle)
      .catch(() => { res.destroy(); })
      .finally(() => pending.delete(task));
    pending.add(task);
  });
  server.maxConnections = 128;
  server.maxRequestsPerSocket = 100;
  try {
    server.listen(config.ACTIVATION_PORT, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    db.close();
    throw error;
  }

  async function shutdown() {
    const closed = once(server, 'close');
    server.close();
    const timer = setTimeout(() => server.closeAllConnections(), 10_000).unref();
    await closed;
    clearTimeout(timer);
    await Promise.allSettled(pending);
    db.close();
  }
  let closing: Promise<void> | undefined;
  return { address: server.address(), close: () => (closing ??= shutdown()) };
}
