import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import type { LocalServiceHost } from '@allay/host-api';
import { LOOPBACK } from './bridge';
import { createSession } from './protocol';

async function serve(socket: Socket, token: string, host: LocalServiceHost, connected: () => void): Promise<void> {
  const deadline = setTimeout(() => socket.destroy(), 3000);
  const request = createSession(() => host.sdkMetadata(), () => {
    clearTimeout(deadline);
    connected();
  }, host.animation, () => host.templateDev(), (tool) => host.beginTool?.(tool));
  let authenticated = false;
  let pending: Buffer[] = [];
  let length = 0;
  try {
    // 按字节限长再解码，既处理半包和粘包，也不为没有换行的输入无限分配内存。
    for await (const data of socket) {
      const chunk = data as Buffer;
      let start = 0;
      while (start < chunk.length && !socket.destroyed) {
        const end = chunk.indexOf(10, start);
        const part = chunk.subarray(start, end < 0 ? chunk.length : end);
        if (length + part.length > (authenticated ? request.limit() : token.length)) return;
        length += part.length;
        pending.push(part);
        if (end < 0) break;
        const line = Buffer.concat(pending, length);
        pending = [];
        if (!authenticated) {
          if (length !== token.length || !timingSafeEqual(line, Buffer.from(token))) return;
          authenticated = true;
        } else {
          const reply = await request(line.toString('utf8'));
          if (socket.destroyed) return;
          if (reply && !socket.write(`${JSON.stringify(reply)}\n`)) await once(socket, 'drain');
        }
        length = 0;
        start = end + 1;
      }
    }
  } finally {
    clearTimeout(deadline);
    socket.destroy();
  }
}

/**
 * 只监听 IPv4 回环 127.0.0.1 上由系统分配的随机端口，每次启用都重新分配端口和令牌。
 * 本机其他进程能连上端口，但没有本次令牌就无法通过认证（docs/decisions.md）。
 */
export async function listen(host: LocalServiceHost) {
  const ticket = { port: 0, token: randomBytes(32).toString('hex') };
  let current: Socket | undefined;
  let stopped = false;
  const server = createServer((socket) => {
    // 只绑定了回环地址，这里再按对端地址拦一次，任何非回环来源都直接断开。
    if (stopped || current || socket.remoteAddress !== LOOPBACK) return socket.destroy();
    current = socket;
    let connected = false;
    socket.once('close', () => {
      if (current !== socket) return;
      current = undefined;
      if (connected) host.disconnected();
    });
    socket.once('end', () => socket.destroy());
    void serve(socket, ticket.token, host, () => {
      connected = true;
      host.connected();
    }).catch(() => socket.destroy());
  });
  server.maxConnections = 1;
  server.listen({ host: LOOPBACK, port: 0, exclusive: true });
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string' || address.address !== LOOPBACK || address.family !== 'IPv4') {
    server.close();
    throw new Error('Local service must listen on IPv4 loopback only');
  }
  ticket.port = address.port;
  server.on('error', host.failed);
  function disconnect() {
    current?.destroy();
    current = undefined;
  }
  return {
    ticket,
    disconnect() {
      ticket.token = randomBytes(32).toString('hex');
      disconnect();
    },
    dispose() {
      if (stopped) return;
      stopped = true;
      disconnect();
      server.close();
    },
  };
}
