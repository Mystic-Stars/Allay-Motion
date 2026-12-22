// 独立的 OpenGL 渲染进程（Electron utilityProcess）。只画光影：不联网、不读写文件，不碰页面。
// 主进程每次转来一个端口，端口另一头是一个引擎 Worker。端口上的消息由 HostSession 校验。
import type { MessagePortMain } from 'electron';
import { HostSession } from '@allay/engine/shaders';
import { openGL } from './opengl';

const { parentPort } = process;
let gl: ReturnType<typeof openGL> | undefined;
let sessions = 0;

function serve(port: MessagePortMain) {
  const session = new HostSession(gl!, { post: (message) => port.postMessage(message) });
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
  gl = openGL();
  parentPort.on('message', ({ data, ports }) => {
    if (!ports[0]) return;
    serve(ports[0]);
    parentPort.postMessage({ type: 'serving', id: data as number });
  });
  parentPort.postMessage({ type: 'ready', renderer: `${gl.renderer} (${gl.vendor})` });
} catch (error) {
  parentPort.postMessage({ type: 'unavailable', reason: String(error instanceof Error ? error.message : error).slice(0, 1024) });
}
