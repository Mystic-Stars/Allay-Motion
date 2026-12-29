// 测试页没有主进程可以开 utilityProcess，所以把引擎发往独立 OpenGL 进程的消息转到 Playwright 的 Node 进程里，
// 交给同一个 HostSession 和同一个原生后端去画。消息照样经过两端的校验，只是换了传输方式。
import type { Page } from '@playwright/test';
import type { HostGL } from '../../apps/desktop/src/gl-host/opengl';
import type { HostPack } from '../../packages/template-sdk/src';
import { HostSession } from '../../packages/engine/src/shaders/session';
import { pixelBytes } from '../../packages/engine/src/shaders/verify';

/** 已经画回去的帧数，用来确认真的走了独立进程这条路 */
export const native = { frames: 0 };

const KINDS = { Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array };
interface Packed { $: keyof typeof KINDS; d: string }
const pack = (_: string, v: unknown) => ArrayBuffer.isView(v) ? { $: v.constructor.name, d: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') } : v;
const unpack = (_: string, v: unknown) => {
  if (!v || typeof v !== 'object' || !('$' in v)) return v;
  const { $, d } = v as Packed;
  return new KINDS[$](new Uint8Array(Buffer.from(d, 'base64')).buffer);
};

let bound = false;
const sessions = new Map<number, HostSession>();
let opened: HostGL | undefined;
/** 原生后端。一个 Node 进程里只能开一次，几个测试文件共用 */
export async function nativeGL(): Promise<HostGL> {
  const { openGL } = await import('../../apps/desktop/src/gl-host/opengl');
  return opened ??= openGL(pixelBytes);
}

let packData: HostPack['data'] | undefined;
/** 让测试页之后创建的引擎能开独立进程，返回值用来撤掉。data 是光影包的内容，代替主进程从本机读到的 */
export async function connectNative(page: Page, data: HostPack['data']): Promise<() => Promise<void>> {
  const gl = await nativeGL();
  packData = data;
  if (!bound) {
    bound = true;
    await page.exposeFunction('allayNativeSend', (id: number, options: Record<string, string>, text: string | null, dimension?: HostPack['dimension']) => {
      if (text === null) { sessions.get(id)?.dispose(); sessions.delete(id); return []; }
      const replies: string[] = [];
      let session = sessions.get(id);
      if (!session) sessions.set(id, session = new HostSession(gl, { post: () => undefined }, { data: packData!, options, dimension }));
      Object.assign(session, { port: { post: (message: { type: string }) => { if (message.type === 'pixels') native.frames++; replies.push(JSON.stringify(message, pack)); } } });
      session.receive(JSON.parse(text, unpack));
      return replies;
    });
  }
  await page.evaluate(() => {
    const kinds = { Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array };
    const encode = (_: string, v: unknown) => {
      if (!ArrayBuffer.isView(v)) return v;
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { $: v.constructor.name, d: btoa(text) };
    };
    const decode = (_: string, v: unknown) => {
      if (!v || typeof v !== 'object' || !('$' in v)) return v;
      const { $, d } = v as { $: keyof typeof kinds; d: string };
      return new kinds[$](Uint8Array.from(atob(d), (c) => c.charCodeAt(0)).buffer);
    };
    const send = (window as unknown as { allayNativeSend(id: number, options: Record<string, string>, text: string | null, dimension?: HostPack['dimension']): Promise<string[]> }).allayNativeSend;
    Object.assign(window, { allay: { gl: { connect: (id: number, _packId: string, options: Record<string, string>, dimension?: HostPack['dimension']) => {
      const { port1, port2 } = new MessageChannel();
      // 一条一条来，和真的进程一样按顺序处理
      let last: Promise<unknown> = Promise.resolve();
      port1.onmessage = ({ data }: MessageEvent<unknown>) => { last = last.then(async () => { for (const reply of await send(id, options, JSON.stringify(data, encode), dimension)) port1.postMessage(JSON.parse(reply, decode)); }); };
      port1.addEventListener('close', () => { void last.then(() => send(id, options, null)); });
      window.postMessage({ type: 'allay:gl-port', id }, '*', [port2]);
      return Promise.resolve({ ok: true });
    } } } });
  });
  return async () => {
    await page.evaluate(() => { delete (window as { allay?: unknown }).allay; });
    for (const session of sessions.values()) session.dispose();
    sessions.clear();
  };
}
