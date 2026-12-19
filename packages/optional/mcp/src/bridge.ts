import { createConnection } from 'node:net';
import type { Readable, Writable } from 'node:stream';
import { z } from 'zod';

/**
 * 唯一允许的地址：IPv4 回环，写死在这里，不接受 localhost、通配地址、IPv6 或任何外部输入。
 * 命名管道在开着文件共享服务时能经 SMB 从网络连入，所以两个平台统一改用只绑定回环的随机端口（docs/decisions.md）。
 */
export const LOOPBACK = '127.0.0.1';

// 桥只接受本次端口号和令牌，不接受地址或路径。客户端用环境变量传入凭据，应用不把凭据写进设置或命令行。
export const Ticket = z.strictObject({ port: z.int().min(1024).max(65535), token: z.string().regex(/^[a-f0-9]{64}$/) });
export type Ticket = z.infer<typeof Ticket>;
export function endpoint(ticket: Ticket): { host: typeof LOOPBACK; port: number } {
  return { host: LOOPBACK, port: Ticket.parse(ticket).port };
}

/** 认证帧只发往回环端口，标准输出只传 MCP 消息。 */
export function bridgeStdio(ticket: Ticket, stdin: Readable, stdout: Writable) {
  const socket = createConnection(endpoint(ticket));
  const close = () => socket.destroy();
  stdin.once('error', close);
  stdout.once('error', close);
  socket.on('error', close);
  socket.once('close', () => {
    stdin.unpipe(socket);
    stdin.off('error', close);
    stdout.off('error', close);
    if (!stdout.writableEnded) stdout.end();
  });
  socket.write(`${ticket.token}\n`);
  stdin.pipe(socket);
  socket.pipe(stdout);
  return socket;
}
