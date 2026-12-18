// 独立 Node 入口，凭据只从本次配置的环境变量读取。错误直接退出，不记录凭据或地址。
import { bridgeStdio, Ticket } from './bridge';

// 端口只认纯十进制数字，不接受地址、小数、指数或前后空白。
const port = process.env.LOCAL_MCP_PORT;
const ticket = Ticket.safeParse({ port: /^[1-9][0-9]{3,4}$/.test(port ?? '') ? Number(port) : Number.NaN, token: process.env.LOCAL_MCP_TOKEN });
delete process.env.LOCAL_MCP_PORT;
delete process.env.LOCAL_MCP_TOKEN;
if (!ticket.success) {
  process.exitCode = 1;
} else {
  const socket = bridgeStdio(ticket.data, process.stdin, process.stdout);
  socket.once('error', () => { process.exitCode = 1; });
  socket.once('close', () => process.stdin.destroy());
}
