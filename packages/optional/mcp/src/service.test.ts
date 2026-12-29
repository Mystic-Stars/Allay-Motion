import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createConnection, Server } from 'node:net';
import { networkInterfaces } from 'node:os';
import { Socket as Datagram } from 'node:dgram';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { LocalToolOutcome } from '@allay/host-api';
import { describe, expect, it, vi } from 'vitest';
import { animationTools, MAX_MESSAGE, toolOf } from './animation';
import { endpoint, LOOPBACK, Ticket } from './bridge';
import { listen } from './listener';
import { createSession, VERSION } from './protocol';
import { activate } from './service';

const metadata = { formatVersion: 1 as const, members: ['example'], easings: ['demo'] };
const on = () => true;
const fakeHost = () => ({ templateDev: vi.fn(on), sdkMetadata: vi.fn(async () => metadata), connected: vi.fn(), disconnected: vi.fn(), failed: vi.fn() });
const line = (method: string, params: object, id?: number) => JSON.stringify({ jsonrpc: '2.0', method, params, id });
const initialize = line('initialize', { protocolVersion: VERSION, clientInfo: { name: 'fixture', version: '1' }, capabilities: {} }, 1);
const ready = line('notifications/initialized', {});
const list = line('tools/list', {}, 2);
const call = line('tools/call', { name: 'get_template_api', arguments: {} }, 3);
const ticketOf = (env: Record<string, string>) => Ticket.parse({ port: Number(env.LOCAL_MCP_PORT), token: env.LOCAL_MCP_TOKEN });

function observeTools() {
  const visits: { name: string; outcomes: LocalToolOutcome[] }[] = [];
  const beginTool = vi.fn((name: string) => {
    const outcomes: LocalToolOutcome[] = [];
    visits.push({ name, outcomes });
    return (outcome: LocalToolOutcome) => { outcomes.push(outcome); };
  });
  return { visits, beginTool };
}

describe('T-MCP 本地只读连接', () => {
  it('独立模拟进程通过 stdin/stdout 和回环端口完成握手、列工具和读取，关闭端口后退出', async () => {
    const { visits, beginTool } = observeTools();
    const host = { ...fakeHost(), beginTool };
    const pipe = await listen(host);
    const bridge = fork(join(import.meta.dirname, 'stdio.ts'), {
      silent: true, execArgv: ['--import', 'tsx'],
      env: { ...process.env, LOCAL_MCP_PORT: String(pipe.ticket.port), LOCAL_MCP_TOKEN: pipe.ticket.token },
    });
    const exit = once(bridge, 'exit');
    const reader = createInterface({ input: bridge.stdout! })[Symbol.asyncIterator]();
    const receive = async (): Promise<unknown> => {
      const message = await reader.next();
      if (message.done) throw new Error('Bridge stopped early');
      return JSON.parse(message.value);
    };
    try {
      bridge.stdin!.write(`${initialize}\n`);
      expect(await receive()).toMatchObject({ id: 1, result: { protocolVersion: VERSION, capabilities: { tools: {} } } });
      bridge.stdin!.write(`${ready}\n${list}\n${call.slice(0, 10)}`);
      bridge.stdin!.write(`${call.slice(10)}\n`);
      const tools = await receive();
      expect(tools).toMatchObject({ id: 2, result: { tools: [{ name: 'get_template_api', annotations: { readOnlyHint: true } }] } });
      expect(await receive()).toMatchObject({ id: 3, result: { structuredContent: metadata } });
      expect(host.sdkMetadata).toHaveBeenCalledTimes(1);
      expect(visits).toEqual([{ name: 'get_template_api', outcomes: ['ok'] }]);
      pipe.dispose();
      expect((await exit)[0]).toBe(0);
    } finally {
      pipe.dispose();
      if (bridge.exitCode === null) bridge.kill();
    }
  });

  it('未初始化、未知工具、注入参数和多余字段都不能触发宿主；失败时隐藏输出和错误', async () => {
    const host = fakeHost();
    const run = createSession(host.sdkMetadata, undefined, undefined, on);
    expect(await run(call)).toMatchObject({ error: { code: -32002 } });
    expect(await run('not json')).toMatchObject({ error: { code: -32700 } });
    expect(await run('{}')).toMatchObject({ error: { code: -32600 } });
    await run(initialize);
    expect(await run(list)).toMatchObject({ error: { code: -32002 } });
    expect(await run(ready)).toBeUndefined();
    expect(await run(line('project.get', {}, 7))).toMatchObject({ error: { code: -32601 } });
    for (const params of [{ name: 'get_template_api', arguments: { path: 'private' } }, { name: 'get_template_api', extra: true }, { name: 'render_frames' }, { name: 'get_project' }, { name: 'save_template' }]) {
      expect(await run(line('tools/call', params, 4))).toMatchObject({ error: { code: -32602 } });
    }
    expect(host.sdkMetadata).not.toHaveBeenCalled();
    host.sdkMetadata.mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce({ ...metadata, source: 'private' } as typeof metadata);
    for (let i = 0; i < 2; i++) {
      const result = await run(call);
      expect(result).toMatchObject({ result: { isError: true } });
      expect(JSON.stringify(result)).not.toContain('private');
    }
  });

  const session = async (reply: unknown = { ok: true }) => {
    const animation = vi.fn(async (_action: unknown): Promise<unknown> => reply);
    const { visits, beginTool } = observeTools();
    const run = createSession(fakeHost().sdkMetadata, undefined, animation, undefined, beginTool);
    await run(initialize);
    await run(ready);
    const tool = (name: string, args: object = {}) => run(line('tools/call', { name, arguments: args }, 9));
    return { animation, run, tool, visits };
  };

  it('T-MCP 轨迹只记握手后的工具请求，未知工具名、客户端标识和参数不会进入回调', async () => {
    const { visits, beginTool } = observeTools();
    const host = fakeHost();
    const run = createSession(host.sdkMetadata, undefined, undefined, () => false, beginTool);
    await run(call);
    await run(initialize);
    await run(call);
    await run(ready);
    await run(list);
    await run(line('ping', {}, 5));
    await run(line('tools/call', { name: 'get_animation' }));
    await run(line('project.get', {}, 6));
    expect(visits).toEqual([]);
    await run(call);
    await run(JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', id: 'private', params: { name: 'private/path', arguments: { file: 'private' } } }));
    await run(line('tools/call', { name: 'constructor' }, 6));
    await run(line('tools/call', {}, 6));
    await run(line('tools/call', { name: 'get_animation', extra: 'private' }, 6));
    expect(beginTool.mock.calls).toEqual([['get_template_api'], ['unknown'], ['unknown'], ['unknown'], ['get_animation']]);
    expect(visits.map((v) => v.outcomes)).toEqual(Array.from({ length: 5 }, () => ['denied']));
    expect(host.sdkMetadata).not.toHaveBeenCalled();
  });

  it('T-MCP 重复请求号也各自配对，异步操作真正结束前保持进行中', async () => {
    const { animation, tool, visits } = await session();
    let release = () => {};
    animation.mockImplementationOnce(() => new Promise((resolve) => {
      release = () => resolve({ saved: false, unsaved: true });
    }));
    const saving = tool('save_animation');
    expect(visits).toEqual([{ name: 'save_animation', outcomes: [] }]);
    expect(await tool('start_export')).toEqual({ jsonrpc: '2.0', id: 9, result: { content: [{ type: 'text', text: '{"ok":true}' }] } });
    expect(visits[0]!.outcomes).toEqual([]);
    release();
    await saving;
    expect(visits).toEqual([{ name: 'save_animation', outcomes: ['canceled'] }, { name: 'start_export', outcomes: ['ok'] }]);
  });

  it('T-MCP 轨迹区分拒绝、等待、失败和后台任务的实际进度', async () => {
    const { animation, tool, visits } = await session();
    await tool('edit_layers', { operations: [] });
    expect(animation).not.toHaveBeenCalled();
    expect(visits[0]).toEqual({ name: 'edit_layers', outcomes: ['denied'] });
    for (const [error, outcome] of [
      ['inactive', 'denied'], ['invalid', 'denied'], ['busy', 'denied'], ['unavailable', 'denied'], ['unsaved', 'denied'],
      ['conflict', 'denied'], ['unsupported', 'denied'], ['waiting', 'waiting'], ['failed', 'failed'], ['tooLarge', 'failed'], ['timeout', 'failed'],
    ] as const) {
      animation.mockResolvedValueOnce({ error });
      expect(await tool('save_animation')).toMatchObject({ result: { isError: true } });
      expect(visits.at(-1), error).toEqual({ name: 'save_animation', outcomes: [outcome] });
    }
    for (const [status, outcome] of [
      ['preparing', 'waiting'], ['rendering', 'waiting'], ['muxing', 'waiting'], ['done', 'ok'], ['canceled', 'canceled'], ['failed', 'failed'],
    ] as const) {
      animation.mockResolvedValueOnce({ status, progress: 0.5 });
      await tool('get_export');
      expect(visits.at(-1), status).toEqual({ name: 'get_export', outcomes: [outcome] });
    }
    animation.mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce({ status: 'done', progress: 1, path: 'private' });
    for (let i = 0; i < 2; i++) {
      const response = await tool('get_export');
      expect(response).toMatchObject({ result: { isError: true } });
      expect(JSON.stringify(response)).not.toContain('private');
      expect(visits.at(-1)).toEqual({ name: 'get_export', outcomes: ['failed'] });
    }
  });

  it('T-MCP 观察回调失败时保留协议原响应', async () => {
    const host = fakeHost();
    const unavailable = () => { throw new Error('private'); };
    for (const beginTool of [unavailable, () => unavailable, () => async () => unavailable()]) {
      const run = createSession(host.sdkMetadata, undefined, undefined, on, beginTool);
      await run(initialize);
      await run(ready);
      expect(await run(call)).toEqual({ jsonrpc: '2.0', id: 3, result: { structuredContent: metadata, content: [{ type: 'text', text: JSON.stringify(metadata) }] } });
      expect(await run(line('tools/call', { name: 'private' }, 4))).toEqual({ jsonrpc: '2.0', id: 4, error: { code: -32602, message: 'Invalid params' } });
    }
    expect(host.sdkMetadata).toHaveBeenCalledTimes(3);
  });

  it('开发模式关着时没有写模板用的工具：不列出，按未知工具拒绝，不读宿主；连接中途开关立即生效', async () => {
    const host = fakeHost();
    let dev = false;
    const run = createSession(host.sdkMetadata, undefined, vi.fn(async () => ({ ok: true })), () => dev);
    await run(initialize);
    await run(ready);
    const names = async () => ((await run(list)) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    expect(await names()).toEqual(animationTools.map((t) => t.name));
    expect(await run(call)).toMatchObject({ error: { code: -32602 } });
    expect(host.sdkMetadata).not.toHaveBeenCalled();
    dev = true;
    expect(await names()).toEqual(['get_template_api', ...animationTools.map((t) => t.name)]);
    expect(await run(call)).toMatchObject({ result: { structuredContent: metadata } });
    dev = false;
    expect(await run(call)).toMatchObject({ error: { code: -32602 } });
    expect(host.sdkMetadata).toHaveBeenCalledOnce();
  });

  it('动画工具拒绝代码、路径和自选任务，问题指到字段；不回传内部结果', async () => {
    const { animation, tool } = await session();
    for (const name of ['animSetText', 'remove_layer', 'project.get', 'constructor', 'toString']) expect(await tool(name)).toMatchObject({ error: { code: -32602 } });
    for (const [name, args] of [
      ['create_animation', { duration: 2, path: 'private' }], ['save_animation', { path: 'private' }], ['start_export', { path: 'private' }],
      ['cancel_export', { taskId: 'other' }], ['get_export', { taskId: 'other' }], ['seek_preview', { t: 301 }], ['list_assets', { kind: 'file' }], ['list_assets', { kind: 'block', limit: 201 }],
      ['render_frames', { times: [] }], ['render_frames', { times: [0, 0, 0, 0, 0, 0, 0] }], ['render_frames', { times: [0], maxEdge: 1025 }], ['render_frames', { times: [0], view: { from: 'above' } }], ['render_frames', { times: [0], quality: 'best' }], ['cancel_render', { id: 1 }],
      ['get_editor_state', { path: 'private' }], ['select_layers', { ids: ['a'], workspace: 'files' }], ['undo_last_edit', {}], ['undo_last_edit', { revision: 1, steps: 9 }],
      ['set_script', { code: '' }], ['set_script', { revision: 1, code: 'x'.repeat(100_001) }], ['set_script', { revision: 1, path: 'private' }], ['bake_script', { revision: 1, tolerance: 0 }], ['set_animation', { animation: {} }], ['edit_layers', { revision: 1, operations: [{ op: 'eval', code: '1' }] }],
    ] as const) {
      const text = JSON.stringify(await tool(name, args));
      expect(text, name).toContain('\\"error\\":\\"invalid\\"');
      expect(text).toContain('issues');
    }
    expect(animation).not.toHaveBeenCalled();
    animation.mockResolvedValueOnce({ status: 'done', progress: 1, path: 'private' });
    const response = await tool('get_export');
    expect(response).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(response)).not.toContain('private');
  });

  it('只读工具标成只读，会改动画或写文件的标成可能破坏', () => {
    const hint = (key: 'readOnlyHint' | 'destructiveHint') => animationTools.filter((t) => t.annotations[key]).map((t) => t.name).sort();
    expect(hint('readOnlyHint')).toEqual(['get_animation', 'get_animation_format', 'get_editor_state', 'get_export', 'get_script', 'get_script_guide', 'get_structure', 'list_assets', 'list_motions', 'list_structures', 'render_frames', 'review_animation']);
    expect(hint('destructiveHint')).toEqual(['bake_script', 'create_animation', 'create_model', 'create_skin', 'create_structure', 'edit_layers', 'save_animation', 'save_motion', 'set_animation', 'set_canvas', 'set_script', 'undo_last_edit', 'update_animation', 'update_model', 'update_motion', 'update_skin', 'update_structure']);
  });

  it('T-MCP-REVIEW 只读分页沿用小消息上限，拒绝透传自由文本、资源路径和修正数据', async () => {
    const { animation, tool, visits } = await session();
    const name = 'review_animation';
    expect(toolOf(name).maxReply ?? MAX_MESSAGE).toBe(64 * 1024);
    expect(toolOf(name).largeInput).not.toBe(true);
    for (const args of [{ limit: 0 }, { limit: 101 }, { offset: -1 }, { offset: 0.5 }, { revision: -1 }, { apply: true }, { 'private/path': 'private' }]) {
      const response = await tool(name, args);
      expect(response).toMatchObject({ result: { isError: true } });
      expect(JSON.stringify(response)).not.toContain('private');
    }
    expect(animation).not.toHaveBeenCalled();
    const issue = { index: 0, code: 'offset', at: 0.25, layer: 'hero', sound: 'sound-1', amount: 120, verified: true, action: 'sound' };
    const report = {
      revision: 9, samples: 30, sparse: false, limited: false, skippedScript: false, partialMedia: false, partialGround: true, total: 100,
      issues: Array.from({ length: 100 }, (_, index) => ({ ...issue, index })),
    };
    animation.mockResolvedValueOnce(report);
    const args = { revision: 9, offset: 0, limit: 100 };
    const result = await tool(name, args);
    expect(animation).toHaveBeenCalledWith({ name, args });
    expect(result).toMatchObject({ result: { content: [{ type: 'text', text: JSON.stringify(report) }] } });
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(MAX_MESSAGE);
    expect(visits.at(-1)).toEqual({ name, outcomes: ['ok'] });
    for (const unsafe of [
      { ...report, path: 'private' }, { ...report, issues: [{ ...issue, layer: 'private/path' }] },
      { ...report, issues: [{ ...issue, repair: { at: 42 } }] }, { ...report, issues: [...report.issues, issue] },
      { error: 'inactive', issues: [{ path: 'private', message: 'private' }] },
    ]) {
      animation.mockResolvedValueOnce(unsafe);
      const rejected = await tool(name);
      expect(rejected).toMatchObject({ result: { isError: true } });
      expect(JSON.stringify(rejected)).not.toContain('private');
    }
    expect(visits.at(-1)).toEqual({ name, outcomes: ['denied'] });
    animation.mockResolvedValueOnce({ error: 'conflict', revision: 10, issues: [{ path: 'private', message: 'private' }] });
    const stale = JSON.stringify(await tool(name, args));
    expect(stale).toContain('revision');
    expect(stale).not.toContain('private');
  });

  it('画面按图片返回；宿主的冲突带上修订号；结果超过上限时报 tooLarge', async () => {
    const { animation, tool, visits } = await session();
    animation.mockResolvedValueOnce({ revision: 3, width: 64, height: 36, frames: [{ t: 0.5, mimeType: 'image/png', data: 'AAAA' }] });
    expect(await tool('render_frames', { times: [0.5] })).toMatchObject({ result: { content: [{ type: 'text', text: '{"revision":3,"width":64,"height":36,"times":[0.5]}' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }] } });
    const parse = (r: unknown) => JSON.parse((r as { result: { content: [{ text: string }] } }).result.content[0].text) as unknown;
    // 高质量还没画完：给进度和下一步怎么办，不带图片
    animation.mockResolvedValueOnce({ rendering: { stage: 'trace', progress: 0.4 } });
    expect(parse(await tool('render_frames', { times: [0.5], quality: 'high' }))).toMatchObject({ rendering: { stage: 'trace', progress: 0.4 }, hint: expect.stringContaining('same arguments') });
    animation.mockResolvedValueOnce({ error: 'unsupported', issues: [{ path: 'quality', message: 'why' }] });
    expect(parse(await tool('render_frames', { times: [0.5], quality: 'high' }))).toMatchObject({ error: 'unsupported', issues: [{ message: 'why' }] });
    animation.mockResolvedValueOnce({ error: 'conflict', revision: 8 });
    expect(parse(await tool('set_animation', { revision: 7, animation: {} }))).toMatchObject({ error: 'conflict', revision: 8 });
    const huge = { revision: 1, canvas: { width: 64, height: 64, fps: 30 }, duration: 1, unsaved: false, codeEditPending: false, animation: 'x'.repeat(5 * 1024 * 1024) };
    animation.mockResolvedValueOnce(huge);
    expect(parse(await tool('get_animation'))).toMatchObject({ error: 'tooLarge' });
    expect(visits.map((v) => v.outcomes)).toEqual([['ok'], ['waiting'], ['denied'], ['denied'], ['failed']]);
  });

  it('只有能带整份文档的工具收得下大消息，握手前一律用小的上限', async () => {
    const { animation, tool, run, visits } = await session({ revision: 2 });
    const big = 'x'.repeat(100_000);
    expect(createSession(fakeHost().sdkMetadata, undefined, animation).limit()).toBe(64 * 1024);
    expect(run.limit()).toBe(960 * 1024);
    expect(await tool('set_animation', { revision: 1, animation: { big } })).toMatchObject({ result: { content: [{}] } });
    expect(await tool('seek_preview', { t: 0, big })).toMatchObject({ error: { code: -32600 } });
    expect(animation).toHaveBeenCalledOnce();
    expect(visits.map((v) => v.outcomes)).toEqual([['ok'], ['failed']]);
  });

  it('整份文档经真实套接字分段到达也能收下，超过上限断开', async () => {
    const host = { ...fakeHost(), animation: vi.fn(async () => ({ revision: 2 })) };
    const pipe = await listen(host);
    try {
      const socket = createConnection(endpoint(pipe.ticket));
      const events = createInterface({ input: socket })[Symbol.asyncIterator]();
      socket.write(`${pipe.ticket.token}\n${initialize}\n${ready}\n`);
      await events.next();
      socket.write(`${line('tools/call', { name: 'set_animation', arguments: { revision: 1, animation: { big: '方'.repeat(200_000) } } }, 5)}\n`);
      expect(JSON.parse((await events.next()).value as string)).toMatchObject({ id: 5, result: { content: [{ text: '{"revision":2}' }] } });
      const closed = once(socket, 'close');
      socket.on('error', () => undefined);
      socket.write('a'.repeat(960 * 1024 + 1));
      await closed;
      expect(host.animation).toHaveBeenCalledOnce();
    } finally {
      pipe.dispose();
    }
  });

  it('拒绝错误令牌、第二个客户端和超长帧，停用后端点失效，重启轮换凭据', async () => {
    const { visits, beginTool } = observeTools();
    const host = { ...fakeHost(), beginTool };
    const pipe = await listen(host);
    const open = () => createConnection(endpoint(pipe.ticket));
    try {
      const bad = open();
      const closed = once(bad, 'close');
      bad.write(`${'x'.repeat(64)}\n${initialize}\n${ready}\n${call}\n`);
      await closed;
      expect(host.sdkMetadata).not.toHaveBeenCalled();
      const first = open();
      first.write(`${pipe.ticket.token}\n${initialize}\n`);
      await once(first, 'data');
      const second = open();
      await once(second, 'close');
      const done = once(first, 'close');
      first.write(`${'a'.repeat(65537)}`);
      await done;
      expect(visits).toEqual([]);
      pipe.dispose();
      await once(open(), 'error');
      const next = await listen(host);
      try {
        expect(next.ticket.token).not.toBe(pipe.ticket.token);
      } finally {
        next.dispose();
      }
    } finally {
      pipe.dispose();
    }
  });

  it('认证后未完成握手的客户端自动断开，不占用下一个连接', async () => {
    const host = fakeHost();
    const pipe = await listen(host);
    try {
      const stalled = createConnection(endpoint(pipe.ticket));
      stalled.write(`${pipe.ticket.token}\n`);
      await once(stalled, 'close');
      expect(host.connected).not.toHaveBeenCalled();
      const next = createConnection(endpoint(pipe.ticket));
      next.write(`${pipe.ticket.token}\n${initialize}\n${ready}\n${call}\n`);
      const events = createInterface({ input: next })[Symbol.asyncIterator]();
      await events.next();
      expect((await events.next()).value).toContain('structuredContent');
      next.destroy();
      expect(host.connected).toHaveBeenCalledOnce();
    } finally {
      pipe.dispose();
    }
  });

  it('T-ARC-3 本机非回环网卡地址连不上，桥只认端口和令牌、不接受地址', async () => {
    const external = Object.values(networkInterfaces()).flat()
      .filter((nic) => nic && nic.family === 'IPv4' && !nic.internal && !nic.address.startsWith('127.'))
      .map((nic) => nic!.address);
    // 不悄悄跳过：没有任何非回环网卡时这条检查没有意义，明确失败。
    expect(external.length, '本机需要至少一块非回环的 IPv4 网卡').toBeGreaterThan(0);
    const host = fakeHost();
    const server = await listen(host);
    try {
      for (const address of external) {
        const socket = createConnection({ host: address, port: server.ticket.port });
        const [error] = await once(socket, 'error') as [NodeJS.ErrnoException];
        expect(error.code, address).toBe('ECONNREFUSED');
      }
      // 回环本身照常可用
      const local = createConnection(endpoint(server.ticket));
      await once(local, 'connect');
      expect(local.remoteAddress).toBe(LOOPBACK);
      local.destroy();
      expect(host.connected).not.toHaveBeenCalled();
    } finally {
      server.dispose();
    }
    const token = 'a'.repeat(64);
    expect(endpoint({ port: 40000, token })).toEqual({ host: '127.0.0.1', port: 40000 });
    for (const ticket of [{ host: '10.0.0.1', port: 40000, token }, { port: '40000', token }, { port: 80, token }, { port: 40000.5, token }]) {
      expect(Ticket.safeParse(ticket).success, JSON.stringify(ticket)).toBe(false);
    }
  });

  it('T-ARC-3 启用和连接只在 IPv4 回环 127.0.0.1 的随机端口上监听，不监听 UDP', async () => {
    const listeners = vi.spyOn(Server.prototype, 'listen');
    const datagrams = vi.spyOn(Datagram.prototype, 'bind');
    try {
      const service = await activate(fakeHost());
      try {
        const env = service.environment();
        const socket = createConnection(endpoint(ticketOf(env)));
        socket.write(`${env.LOCAL_MCP_TOKEN}\n${initialize}\n${ready}\n`);
        await once(socket, 'data');
        socket.destroy();
        expect(listeners).toHaveBeenCalledTimes(1);
        expect(listeners).toHaveBeenCalledWith({ host: '127.0.0.1', port: 0, exclusive: true });
        expect(Number(env.LOCAL_MCP_PORT)).toBeGreaterThanOrEqual(1024);
        expect(datagrams).not.toHaveBeenCalled();
      } finally {
        service.dispose();
      }
    } finally {
      listeners.mockRestore();
      datagrams.mockRestore();
    }
  });

  it('主动断开使旧令牌失效，客户端自行退出后可用当前配置重连', async () => {
    const host = fakeHost();
    const service = await activate(host);
    const connect = async (env = service.environment()) => {
      const socket = createConnection(endpoint(ticketOf(env)));
      socket.write(`${env.LOCAL_MCP_TOKEN}\n${initialize}\n${ready}\n${call}\n`);
      const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
      await lines.next();
      expect((await lines.next()).value).toContain('structuredContent');
      return socket;
    };
    try {
      const first = await connect();
      const previous = service.environment();
      const closed = once(first, 'close');
      service.disconnect();
      await closed;
      expect(service.environment().LOCAL_MCP_TOKEN !== previous.LOCAL_MCP_TOKEN).toBe(true);
      const stale = createConnection(endpoint(ticketOf(previous)));
      const rejected = once(stale, 'close');
      stale.write(`${previous.LOCAL_MCP_TOKEN}\n${initialize}\n${ready}\n${call}\n`);
      await rejected;
      expect(host.connected).toHaveBeenCalledOnce();
      expect(host.sdkMetadata).toHaveBeenCalledOnce();
      const fresh = service.environment();
      const second = await connect(fresh);
      expect(host.connected).toHaveBeenCalledTimes(2);
      expect(host.sdkMetadata).toHaveBeenCalledTimes(2);
      expect(host.disconnected).not.toHaveBeenCalled();
      second.destroy();
      await vi.waitFor(() => expect(host.disconnected).toHaveBeenCalledOnce());
      const third = await connect(fresh);
      expect(host.sdkMetadata).toHaveBeenCalledTimes(3);
      third.destroy();
    } finally {
      service.dispose();
    }
  });
});
