// MCP 2025-11-25 的有状态 stdio 子集。工具表是白名单，永远不把客户端的字符串当成宿主命令。
import type { LocalServiceHost, LocalToolOutcome } from '@allay/host-api';
import { z } from 'zod';
import { animationTools, callTool, isTool, MAX_DOCUMENT_MESSAGE, MAX_MESSAGE, toolOf } from './animation';

export const VERSION = '2025-11-25';
/** 写模板用的工具：只在开发模式打开时提供，关着时不列出，按未知工具处理 */
const TOOL = {
  name: 'get_template_api',
  description: 'Read public SDK member names and easing names only.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
};
const Identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
export const Metadata = z.strictObject({ formatVersion: z.literal(1), members: z.array(Identifier).max(256), easings: z.array(Identifier).max(256) });
const Id = z.union([z.int(), z.string().max(128)]);
const Envelope = z.strictObject({ jsonrpc: z.literal('2.0'), id: Id.optional(), method: z.string().min(1).max(128), params: z.unknown().optional() });
const Empty = z.strictObject({});
const Options = z.strictObject({ _meta: z.record(z.string(), z.unknown()).optional() });
const Initialize = Options.extend({
  protocolVersion: z.string().min(1).max(32),
  capabilities: z.record(z.string(), z.unknown()),
  clientInfo: z.object({ name: z.string().min(1).max(128), version: z.string().max(64) }),
});
const Call = Options.extend({ name: z.string().max(64), arguments: z.unknown().optional() });

function error(id: string | number | null, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export function createSession(
  read: LocalServiceHost['sdkMetadata'],
  connected: () => void = () => undefined,
  animation?: LocalServiceHost['animation'],
  templateDev: LocalServiceHost['templateDev'] = () => false,
  beginTool?: LocalServiceHost['beginTool'],
) {
  let phase: 'new' | 'initializing' | 'ready' = 'new';
  const receive = async (line: string) => {
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      return error(null, -32700, 'Parse error');
    }
    const request = Envelope.safeParse(raw);
    if (!request.success) return error(null, -32600, 'Invalid request');
    const { id, method, params } = request.data;
    if (id === undefined) {
      if (method === 'notifications/initialized' && phase === 'initializing' && Options.optional().safeParse(params).success) {
        phase = 'ready';
        connected();
      }
      return;
    }
    const result = (value: object) => ({ jsonrpc: '2.0', id, result: value });
    const invalid = () => error(id, -32602, 'Invalid params');
    if (method === 'ping') return Options.optional().safeParse(params).success ? result({}) : invalid();
    if (method === 'initialize' && phase === 'new') {
      if (!Initialize.safeParse(params).success) return invalid();
      phase = 'initializing';
      return result({ protocolVersion: VERSION, capabilities: { tools: {} }, serverInfo: { name: 'local-sdk', version: '0.1.0' } });
    }
    if (phase !== 'ready') return error(id, -32002, 'Server not initialized');
    if (method === 'tools/list') return Options.optional().safeParse(params).success ? result({ tools: [...(templateDev() ? [TOOL] : []), ...(animation ? animationTools : [])] }) : invalid();
    if (method !== 'tools/call') return error(id, -32601, 'Method not found');
    // 每次调用各自持有结束回调。客户端可重复使用请求号，工具名也可能夹带路径等私密内容。
    let finish: ((outcome: LocalToolOutcome) => void) | undefined;
    const label = typeof params === 'object' && params !== null && 'name' in params ? params.name : null;
    try {
      finish = beginTool?.(typeof label === 'string' && (label === TOOL.name || isTool(label)) ? label : 'unknown');
    } catch {
      // 界面提示失败不应影响客户端，也不向它暴露错误信息。
    }
    let outcome: LocalToolOutcome = 'denied';
    try {
      const call = Call.safeParse(params);
      if (!call.success) return invalid();
      const { name, arguments: args = {} } = call.data;
      if (Buffer.byteLength(line) > MAX_MESSAGE && !(isTool(name) && toolOf(name).largeInput)) {
        outcome = 'failed';
        return error(id, -32600, 'Message too large');
      }
      if (name !== TOOL.name) {
        if (!isTool(name) || !animation) return invalid();
        return result(await callTool(name, args, animation, (status) => { outcome = status; }));
      }
      if (!templateDev() || !Empty.safeParse(args).success) return invalid();
      const data = Metadata.parse(await read());
      outcome = 'ok';
      return result({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
    } catch {
      outcome = 'failed';
      // 不透传 IPC 错误、路径和宿主输出。
      return result({ isError: true, content: [{ type: 'text', text: 'Tool unavailable' }] });
    } finally {
      if (finish) {
        try {
          void Promise.resolve(finish(outcome)).catch(() => undefined);
        } catch {
          // 轨迹是旁路提示，窗口关闭等情况不能改变原响应。
        }
      }
    }
  };
  /** 下一行最多多少字节：握手完成之前一律用小的上限；之后先按大的收，是不是能带整份文档的工具解析后再查 */
  return Object.assign(receive, { limit: () => (phase === 'ready' && animation ? MAX_DOCUMENT_MESSAGE : MAX_MESSAGE) });
}
