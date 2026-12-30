import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AnimationResult, LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';
import type { LocalServiceHost } from '../../packages/host-api/src/index';
import { discoverServices, LocalServices } from '../../apps/desktop/src/main/local-services';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { ServiceMessages, ServicesSchema } from '../../apps/desktop/src/shared/local-services';
import type { ServiceActivity } from '../../apps/desktop/src/shared/service-activity';

function fixture() {
  const labels = Object.fromEntries(Object.keys(ServiceMessages.shape.en.shape).map((key) => [key, key]));
  const messages = ServiceMessages.parse({ en: labels, 'zh-CN': labels });
  const service = { dispose: vi.fn(), environment: () => ({ key: 'private' }), disconnect: vi.fn() };
  const activate = vi.fn(async (_host: LocalServiceHost) => service);
  const load = vi.fn(async () => ({ activate }));
  const entries = discoverServices({ '/fake/src/service.json': messages }, { '/fake/src/service.ts': load });
  const host = {
    activity: { enabled: vi.fn(() => false), send: vi.fn((_event: ServiceActivity) => undefined) },
    enabled: vi.fn(() => true), templateDev: vi.fn(() => true), confirm: vi.fn(async () => true), changed: vi.fn(), copy: vi.fn(async () => undefined),
    sdkMetadata: vi.fn(async () => ({ formatVersion: 1 as const, members: [], easings: [] })),
    animation: vi.fn(async ({ action }: LocalAnimationRequest): Promise<AnimationResult> => (action === 'describe' ? { target: 'a@', title: 'Mine' } : { ok: true })),
  };
  const manager = new LocalServices(entries, host);
  const status = () => ServicesSchema.parse(manager.list())[0]?.status;
  return { service, host, manager, activate, load, status };
}

describe('T-DEV-4 主进程可选服务', () => {
  it('T-MCP-TRACE 只展示已连接客户端的调用，默认关闭；开启显示不授权、不显示任意工具名或参数', async () => {
    const { manager, host, activate, status } = fixture();
    await manager.act('fake', 'start');
    const client = activate.mock.calls[0]![0];
    host.activity.enabled.mockReturnValue(true);
    expect(client.beginTool!('get_animation')).toBeUndefined();
    client.connected();
    host.activity.enabled.mockReturnValue(false);
    expect(client.beginTool!('get_animation')).toBeUndefined();
    expect(host.activity.send).not.toHaveBeenCalled();
    host.activity.enabled.mockReturnValue(true);
    const end = client.beginTool!('untrusted-content')!;
    end('denied');
    end('ok');
    expect(status()).toBe('connected');
    expect(await client.animation!({ name: 'get_editor_state', args: {} })).toEqual({ error: 'inactive' });
    expect(host.activity.send.mock.calls.map(([e]) => e)).toEqual([
      { type: 'call', service: 'fake', sequence: 1, tool: 'unknown', phase: 'running' },
      { type: 'call', service: 'fake', sequence: 1, tool: 'unknown', phase: 'denied' },
    ]);
    await manager.act('fake', 'grant');
    const done = client.beginTool!('edit_layers')!;
    await client.animation!({ name: 'edit_layers', args: { revision: 0, operations: [
      { op: 'add', layer: { id: 'private-layer', type: 'text', text: 'private text' } },
      { op: 'setKey', id: 'private-layer', prop: 'x', t: 0, v: 10 },
    ] } });
    done('ok');
    expect(host.activity.send).toHaveBeenCalledTimes(4);
    expect(host.activity.send).toHaveBeenLastCalledWith({
      type: 'call', service: 'fake', sequence: 2, tool: 'edit_layers', phase: 'ok', detail: { kind: 'timeline', keyAt: 0 },
    });
    expect(JSON.stringify(host.activity.send.mock.calls)).not.toMatch(/untrusted|private|revision|connection|grant/);
    manager.stopAll();
  });

  it('T-MCP-TRACE 断开就清空，跨重连或关闭后迟到的调用不重现，通知失败不影响授权', async () => {
    const { manager, host, activate, status } = fixture();
    host.activity.enabled.mockReturnValue(true);
    await manager.act('fake', 'start');
    const client = activate.mock.calls[0]![0];
    client.connected();
    const old = client.beginTool!('get_editor_state')!;
    client.disconnected();
    client.connected();
    old('ok');
    expect(host.activity.send).toHaveBeenCalledTimes(2);
    expect(host.activity.send).toHaveBeenLastCalledWith({ type: 'clear', service: 'fake' });
    await manager.act('fake', 'grant');
    host.activity.send.mockImplementationOnce(() => { throw new Error('closed'); });
    const current = client.beginTool!('seek_preview')!;
    expect(await client.animation!({ name: 'seek_preview', args: { t: 0.5 } })).toEqual({ ok: true });
    expect(status()).toBe('editing');
    current('ok');
    expect(host.activity.send).toHaveBeenLastCalledWith({ type: 'call', tool: 'seek_preview', service: 'fake', sequence: 2, phase: 'ok' });
    const late = client.beginTool!('get_animation')!;
    manager.stopAll();
    late('failed');
    expect(host.activity.send).toHaveBeenLastCalledWith({ type: 'clear', service: 'fake' });
  });

  it('实际构建按目录发现，整个目录移除、缺入口或缺说明时没有服务', async () => {
    const root = join(import.meta.dirname, '../../packages/optional');
    const expected = existsSync(root) ? readdirSync(root).filter((id) => ['service.json', 'service.ts'].every((file) => existsSync(join(root, id, 'src', file)))) : [];
    expect([...discoverServices().keys()].sort()).toEqual(expected.sort());
    expect(discoverServices({}, {}).size).toBe(0);
    expect(discoverServices({}, undefined).size).toBe(0);
    expect(discoverServices(undefined, {}).size).toBe(0);
    const { host } = fixture();
    const manager = new LocalServices(new Map(), host);
    await manager.act('fake', 'start');
    expect(manager.list()).toEqual([]);
    expect(host.confirm).not.toHaveBeenCalled();
  });

  it('默认关闭，没有主窗口、拒绝、取消和未知 id 都不加载', async () => {
    const { manager, load, host, status } = fixture();
    expect(status()).toBe('off');
    host.enabled.mockReturnValueOnce(false);
    await manager.act('fake', 'start');
    await manager.act('constructor', 'start');
    await manager.act('fake', 'copy');
    expect(host.confirm).not.toHaveBeenCalled();
    host.confirm.mockResolvedValueOnce(false);
    await manager.act('fake', 'start');
    const pending = manager.act('fake', 'start');
    manager.stopAll();
    await pending;
    expect(status()).toBe('off');
    expect(load).not.toHaveBeenCalled();
    for (const args of [['../fake', 'start'], ['fake', 'launch'], ['fake', 'start', {}]]) {
      expect(IPC_ARGS['host:serviceAction'].safeParse(args).success).toBe(false);
    }
  });

  it('启停、重复启动、断开和重连，停用后需要重新确认', async () => {
    const { manager, service, host, status, activate } = fixture();
    await Promise.all([manager.act('fake', 'start'), manager.act('fake', 'start')]);
    expect(status()).toBe('listening');
    expect(host.confirm).toHaveBeenCalledTimes(1);
    const client = activate.mock.calls[0]![0];
    expect(() => client.sdkMetadata()).toThrow();
    client.connected();
    expect(status()).toBe('connected');
    await client.sdkMetadata();
    expect(host.sdkMetadata).toHaveBeenCalledOnce();
    await manager.act('fake', 'disconnect');
    expect(status()).toBe('listening');
    expect(service.disconnect).toHaveBeenCalledOnce();
    client.connected();
    client.disconnected();
    expect(status()).toBe('listening');
    await manager.act('fake', 'stop');
    expect(service.dispose).toHaveBeenCalledOnce();
    await manager.act('fake', 'start');
    expect(host.confirm).toHaveBeenCalledTimes(2);
    client.connected();
    expect(status()).toBe('listening');
    expect(() => client.sdkMetadata()).toThrow();
    manager.stopAll();
  });

  it('开发模式关着也能启动、授权、读写动画，每一步照样确认；模板接口名拿不到', async () => {
    const { manager, host, activate, status } = fixture();
    host.templateDev.mockReturnValue(false);
    await manager.act('fake', 'start');
    expect(host.confirm).toHaveBeenLastCalledWith(expect.anything(), 'start');
    const client = activate.mock.calls[0]![0];
    client.connected();
    expect(client.templateDev()).toBe(false);
    expect(() => client.sdkMetadata()).toThrow();
    expect(await client.animation!({ name: 'get_animation', args: {} })).toEqual({ error: 'inactive' });
    await manager.act('fake', 'grant');
    expect(host.confirm).toHaveBeenLastCalledWith(expect.anything(), 'grantOpen', 'Mine');
    expect(status()).toBe('editing');
    expect(await client.animation!({ name: 'get_animation', args: {} })).toEqual({ ok: true });
    expect(host.sdkMetadata).not.toHaveBeenCalled();
    host.templateDev.mockReturnValue(true);
    expect(client.templateDev()).toBe(true);
    await client.sdkMetadata();
    expect(host.sdkMetadata).toHaveBeenCalledOnce();
    manager.stopAll();
    expect(client.templateDev()).toBe(false);
  });

  it('复制配置单独确认，状态不带令牌，取消或关闭后不能复制', async () => {
    const { manager, host } = fixture();
    await manager.act('fake', 'start');
    expect(host.copy).not.toHaveBeenCalled();
    host.confirm.mockResolvedValueOnce(false);
    await manager.act('fake', 'copy');
    expect(host.copy).not.toHaveBeenCalled();
    await manager.act('fake', 'copy');
    expect(host.copy).toHaveBeenCalledWith('fake', { key: 'private' });
    expect(JSON.stringify(manager.list())).not.toContain('private');
    const pending = manager.act('fake', 'copy');
    manager.stopAll();
    await pending;
    expect(host.copy).toHaveBeenCalledOnce();
  });

  it('按连接确认动画写入，断线使待确认的授权和导出失效，重连不继承权限', async () => {
    const { manager, host, activate, status } = fixture();
    await manager.act('fake', 'start');
    const client = activate.mock.calls[0]![0];
    client.connected();
    const create = () => client.animation!({ name: 'create_animation', args: { duration: 1 } });
    expect(await create()).toEqual({ error: 'inactive' });
    const pending = manager.act('fake', 'grant');
    client.disconnected();
    client.connected();
    await pending;
    expect(status()).toBe('connected');
    expect(await create()).toEqual({ error: 'inactive' });
    await manager.act('fake', 'grant');
    expect(status()).toBe('editing');
    expect(await create()).toEqual({ ok: true });
    expect(await create()).toEqual({ ok: true });
    expect(host.confirm).toHaveBeenLastCalledWith(expect.anything(), 'grantOpen', 'Mine');
    await expect(client.animation!({ name: 'start_export', args: { path: 'private' } })).rejects.toThrow();
    const exporting = client.animation!({ name: 'start_export', args: {} });
    await manager.act('fake', 'disconnect');
    client.connected();
    expect(await exporting).toEqual({ error: 'unavailable' });
    expect(await create()).toEqual({ error: 'inactive' });
    expect(host.animation).not.toHaveBeenCalledWith(expect.objectContaining({ action: expect.objectContaining({ name: 'start_export' }) }));
    expect(host.animation).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'revoke' }));
    manager.stopAll();
  });

  it('一键撤销后连接还在，旧授权的请求作废，重新授权要再点一次；失去工程时状态立即退回', async () => {
    const { manager, host, activate, status } = fixture();
    await manager.act('fake', 'start');
    const client = activate.mock.calls[0]![0];
    client.connected();
    const read = () => client.animation!({ name: 'get_animation', args: {} });
    await manager.act('fake', 'grant');
    const first = host.animation.mock.lastCall![0].connection;
    expect(manager.granted(first)).toBe(true);
    let finish = (_: AnimationResult) => {};
    host.animation.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const late = read();
    await manager.act('fake', 'revoke');
    expect(manager.granted(first)).toBe(false);
    finish({ ok: true });
    expect(await late).toEqual({ error: 'inactive' });
    expect(status()).toBe('connected');
    expect(await read()).toEqual({ error: 'inactive' });
    await manager.act('fake', 'grant');
    expect(status()).toBe('editing');
    expect(host.animation.mock.lastCall![0].connection).not.toBe(first);
    host.animation.mockResolvedValueOnce({ error: 'inactive' });
    await read();
    expect(status()).toBe('connected');
    manager.stopAll();
  });

  it('拒绝授权不读工程；没有打开动画时问的是新建；不能授权时可以再试', async () => {
    const { manager, host, activate, status } = fixture();
    await manager.act('fake', 'start');
    activate.mock.calls[0]![0].connected();
    host.confirm.mockResolvedValueOnce(false);
    host.animation.mockResolvedValueOnce({ target: null, title: null });
    await manager.act('fake', 'grant');
    expect(host.confirm).toHaveBeenLastCalledWith(expect.anything(), 'grantNew');
    expect(host.animation).toHaveBeenCalledTimes(1);
    expect(status()).toBe('connected');
    host.animation.mockResolvedValueOnce({ error: 'inactive' });
    await manager.act('fake', 'grant');
    expect(status()).toBe('blocked');
    await manager.act('fake', 'grant');
    expect(status()).toBe('editing');
    manager.stopAll();
  });

  it('系统剪贴板写入失败时废弃凭据和管道，不留下未处理的异步异常', async () => {
    const { manager, service, host, status } = fixture();
    host.copy.mockRejectedValueOnce(new Error('unavailable'));
    await manager.act('fake', 'start');
    await manager.act('fake', 'copy');
    expect(status()).toBe('failed');
    expect(service.dispose).toHaveBeenCalledOnce();
  });

  it('服务异常立即释放管道，重启需要重新同意', async () => {
    const { manager, service, host, status, activate } = fixture();
    await manager.act('fake', 'start');
    activate.mock.calls[0]![0].failed();
    expect(status()).toBe('failed');
    expect(service.dispose).toHaveBeenCalledOnce();
    await manager.act('fake', 'start');
    expect(host.confirm).toHaveBeenCalledTimes(2);
    expect(status()).toBe('listening');
    manager.stopAll();
  });

  it('关闭时仍在装载，晚到的结果不能重新打开管道', async () => {
    const { manager, activate, service, status } = fixture();
    activate.mockImplementationOnce(async () => {
      manager.stopAll();
      return service;
    });
    await manager.act('fake', 'start');
    expect(status()).toBe('off');
    expect(service.dispose).toHaveBeenCalledOnce();
  });
});
