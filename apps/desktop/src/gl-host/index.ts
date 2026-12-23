// 独立的 OpenGL 渲染进程（Electron utilityProcess）。只画光影：不联网、不读写文件，不碰页面。
// 主进程每次转来一个端口和要画的光影包，端口另一头是一个引擎 Worker。端口上的消息由 HostSession 校验。
import type { MessagePortMain } from 'electron';
import { hostPackSchema, type HostPack } from '@allay/template-sdk';
import { z } from 'zod';
import { HostSession, pixelBytes } from '@allay/engine/shaders';
import { openGL } from './opengl';

const { parentPort } = process;
const serveSchema = z.strictObject({ id: z.int(), pack: hostPackSchema });
let gl: ReturnType<typeof openGL> | undefined;
let sessions = 0;
/** 应用同时最多开着预览、导出、杂务几个引擎。模板脚本反复要端口时到这里为止 */
const MAX_SESSIONS = 16;

function serve(port: MessagePortMain, pack: HostPack) {
  if (sessions >= MAX_SESSIONS) { port.close(); return; }
  const session = new HostSession(gl!, { post: (message) => port.postMessage(message) }, pack);
  sessions++;
  port.on('message', ({ data }) => {
    session.receive(data);
    // 显卡重置以后这个上下文再也画不了东西。退出，下次用到时主进程会另开一个
    if (gl!.lost()) process.exit(1);
  });
  port.on('close', () => {
    session.dispose();
    if (--sessions === 0) parentPort.postMessage({ type: 'idle' });
  });
  port.start();
}

try {
  gl = openGL(pixelBytes);
  parentPort.on('message', ({ data, ports }) => {
    if (!ports[0]) return;
    const request = serveSchema.safeParse(data);
    if (!request.success) { ports[0].close(); return; }
    serve(ports[0], request.data.pack);
    parentPort.postMessage({ type: 'serving', id: request.data.id });
  });
  parentPort.postMessage({ type: 'ready', renderer: `${gl.renderer} (${gl.vendor})` });
} catch (error) {
  parentPort.postMessage({ type: 'unavailable', reason: String(error instanceof Error ? error.message : error).slice(0, 1024) });
}
