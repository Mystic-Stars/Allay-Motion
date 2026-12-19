import { z } from 'zod';
import { shaderIssueSchema, shaderPackDataSchema, type LoadRequest, type ShaderSettings, type ShaderPackData } from '@allay/template-sdk';

// 单包最多 64 MiB。只留最近一个内容 ID，选项 Worker 和预览共用同一次读取，重扫、切资源栈及导出前重新核实。
let cached: { id: string; data: Promise<ShaderPackData | null> } | undefined;
let missingOnCheck: ((id: string) => void) | undefined;
// 同一个失效 ID 只通知一次：否则预览重载会让遮盖检查重跑，再次读到缺包又触发重载。
let reportedMissing: string | undefined;
/** 导出或遮盖检查发现旧 ID 已失效时，通知预览放弃已装载的版本。 */
export function onShaderMissing(callback: (id: string) => void) { missingOnCheck = callback; }
export function invalidateShaderCache() { cached = undefined; reportedMissing = undefined; }
export function readShader(id: string, fresh = false): Promise<ShaderPackData | null> {
  if (!fresh && cached?.id === id) return cached.data;
  const data = window.allay.resources.readShaderPack(id)
    .then(value => shaderPackDataSchema.safeParse(value).data ?? null)
    .catch(() => null);
  cached = { id, data };
  void data.then(value => {
    if (value) {
      if (reportedMissing === id) reportedMissing = undefined;
      return;
    }
    if (cached?.data !== data) return;
    cached = undefined;
    if (!fresh || reportedMissing === id) return;
    reportedMissing = id;
    missingOnCheck?.(id);
  });
  return data;
}

export async function loadShader(settings?: ShaderSettings, fresh = false): Promise<LoadRequest['shader']> {
  if (!settings) return undefined;
  return { settings, data: settings.enabled ? await readShader(settings.packId, fresh) : null };
}

const strings = z.array(z.string());
const optionsSchema = z.strictObject({
  options: z.array(z.object({ name: z.string(), values: strings, defaultValue: z.string(), description: z.string().optional() })),
  profiles: z.record(z.string(), z.record(z.string(), z.string())), sliders: strings, screens: z.record(z.string(), strings),
  lang: z.record(z.string(), z.record(z.string(), z.string())), error: shaderIssueSchema.optional(),
});
export type ShaderOptionsInfo = z.infer<typeof optionsSchema>;

// 大包的宏和表达式处理留在可终止的 Worker，不能阻塞资源面板。
export async function shaderOptions(id: string): Promise<ShaderOptionsInfo> {
  const empty = { options: [], profiles: {}, sliders: [], screens: {}, lang: {} };
  const data = await readShader(id);
  if (!data) return { ...empty, error: { code: 'missing' } };
  const worker = new Worker(new URL('./shader-options.worker.ts', import.meta.url), { type: 'module' });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await new Promise<unknown>((resolve) => {
      timeout = setTimeout(() => resolve({ ...empty, error: { code: 'timeout' } }), 8000);
      worker.onmessage = e => resolve(e.data);
      worker.onerror = e => resolve({ ...empty, error: { code: 'options', detail: e.message.slice(0, 2048) } });
      worker.postMessage(data);
    });
    return optionsSchema.parse(result);
  } finally { clearTimeout(timeout); worker.terminate(); }
}
