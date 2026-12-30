// 向主进程要一条通到独立 OpenGL 进程的端口，那边画的光影包由主进程按 id 读出来直接给它。端口不能作为 IPC 返回值，由 preload 用 window.postMessage 转交。
import type { ShaderProgram } from '@allay/template-sdk';
import { z } from 'zod';

const resultSchema = z.discriminatedUnion('ok', [z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), reason: z.string().max(1024) })]);
const portSchema = z.object({ type: z.literal('allay:gl-port'), id: z.int() });
let next = 0;

/** 端到端测试和网站没有这个接口 */
export const hasGlHost = () => typeof window !== 'undefined' && typeof window.allay?.gl?.connect === 'function';

export async function openShaderPort({ packId, options, dimension }: ShaderProgram): Promise<MessagePort> {
  const id = ++next;
  const abort = new AbortController();
  const port = new Promise<MessagePort>((resolve) => {
    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source === window && portSchema.safeParse(event.data).data?.id === id && event.ports[0]) resolve(event.ports[0]);
    }, { signal: abort.signal });
  });
  try {
    const result = resultSchema.parse(await (dimension ? window.allay.gl.connect(id, packId, options, dimension) : window.allay.gl.connect(id, packId, options)));
    if (!result.ok) throw new Error(result.reason);
    return await port;
  } finally { abort.abort(); }
}
