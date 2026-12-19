import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { z } from 'zod';
import { SdkMetadataSchema } from '../../apps/desktop/src/shared/local-services';
import { decodeFrame } from '../export/ffmpeg';
import { launchApp, makeUserDataDir, readMainLog, removeUserDataDir, requirePinnedFfmpeg, ROOT } from './helpers';

// 只启动本次本地构建的桥。配置由测试替身截获，不写系统剪贴板，也不启动第三方客户端。
async function mockClient(app: ElectronApplication, id: string) {
  const bridge = join(ROOT, 'apps/desktop/out/main/bridges', `${id}.cjs`);
  const text = await app.evaluate(() => (globalThis as { testClipboard?: string }).testClipboard);
  if (!text) throw new Error('No test configuration');
  const config = z.object({ mcpServers: z.record(z.string(), z.strictObject({
    command: z.literal('node'), args: z.tuple([z.literal(bridge)]),
    env: z.strictObject({ LOCAL_MCP_PORT: z.string().regex(/^[1-9][0-9]{3,4}$/), LOCAL_MCP_TOKEN: z.string().regex(/^[a-f0-9]{64}$/) }),
  })) }).parse(JSON.parse(text)).mcpServers[id]!;
  const child = spawn(process.execPath, [bridge], { env: { ...process.env, ...config.env }, stdio: 'pipe' });
  const closed = once(child, 'close');
  const input = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const send = (method: string, params: object, id?: number) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params, id })}\n`);
  const receive = async (): Promise<unknown> => {
    const next = await input.next();
    if (next.done) throw new Error('Local bridge closed early');
    return JSON.parse(next.value);
  };
  try {
    send('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'fixture', version: '1' }, capabilities: {} }, 1);
    expect(await receive()).toMatchObject({ id: 1, result: { capabilities: { tools: {} } } });
    send('notifications/initialized', {});
    send('tools/list', {}, 2);
    const listing = z.object({ id: z.literal(2), result: z.object({ tools: z.array(z.object({ name: z.string() })) }) }).parse(await receive());
    expect(listing.result.tools.map((tool) => tool.name)).toEqual(['get_template_api', 'create_animation', 'add_shape', 'edit_shape', 'set_keyframe', 'seek_preview', 'start_export', 'get_export', 'cancel_export']);
    send('tools/call', { name: 'get_template_api', arguments: {} }, 3);
    const reply = z.object({ id: z.literal(3), result: z.object({ structuredContent: SdkMetadataSchema }) }).parse(await receive());
    expect(reply.result.structuredContent.members).toContain('ease');
    send('tools/call', { name: 'get_project' }, 4);
    expect(await receive()).toMatchObject({ id: 4, error: { code: -32602 } });
    let requestId = 4;
    const call = async (name: string, args: object = {}) => {
      send('tools/call', { name, arguments: args }, ++requestId);
      const response = z.object({ id: z.literal(requestId), result: z.object({
        isError: z.boolean().optional(), structuredContent: z.unknown().optional(), content: z.array(z.object({ text: z.string() })),
      }) }).parse(await receive()).result;
      if (response.isError) return response.content[0]!.text;
      expect(response.content[0]!.text).toBe(JSON.stringify(response.structuredContent));
      return response.structuredContent;
    };
    return { closed, call };
  } catch (error) {
    child.kill();
    throw error;
  }
}

test('T-DEV-4 本地服务的双语设置、确认、模拟连接、重连和停用', async () => {
  const dir = makeUserDataDir();
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates') });
  try {
    const root = join(ROOT, 'packages/optional');
    const expected = existsSync(root) ? readdirSync(root).filter((id) => existsSync(join(root, id, 'src/service.ts'))) : [];
    // 即使构建时移除了可选服务，两个宿主入口也必须拒绝畸形参数。
    const rejected = await page.evaluate(async () => {
      const host = window.allay.host as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
      const attempts = [host.services!(1), host.serviceAction!('../x', 'start'), host.serviceAction!('x', 'run'), host.serviceAction!('x', 'copy', {})];
      const results = await Promise.allSettled(attempts);
      return results.every((entry) => entry.status === 'rejected' && String(entry.reason).includes('invalid arguments'));
    });
    expect(rejected).toBe(true);
    const services = await page.evaluate(() => window.allay.host.services());
    expect(services.map((s) => s.id).sort()).toEqual(expected.sort());
    await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
    await page.evaluate(() => window.__allayTest!.dispatch('settings', { page: 'developer' }));
    const devMode = page.getByTestId('settings-dev-mode');
    await expect(devMode).toBeVisible();
    for (const { id, status, messages } of services) {
      expect(status).toBe('off');
      const control = (key: string) => page.getByTestId(`service-${id}-${key}`);
      await expect(control('start')).toBeDisabled();
      await devMode.click();
      await expect(control('status')).toHaveText(messages.en.off);
      await app.evaluate(({ dialog, clipboard }, translations) => {
        let approved = false;
        const native = dialog as unknown as Record<string, unknown>;
        native.showMessageBox = async (_win: unknown, options: { defaultId: number; cancelId: number; message: string; detail: string }) => {
          const known = Object.values(translations).some((t) => (t.prompt === options.message && t.detail === options.detail) || (t.copy === options.message && t.warning === options.detail));
          if (options.defaultId !== 0 || options.cancelId !== 0 || !known) throw new Error('Missing consent prompt');
          const response = approved ? 1 : 0;
          approved = true;
          return { response, checkboxChecked: false };
        };
        clipboard.writeText = async (value: string) => { (globalThis as { testClipboard?: string }).testClipboard = value; };
      }, messages);
      await page.evaluate((key) => window.allay.host.serviceAction(key, 'start'), id);
      expect((await page.evaluate(() => window.allay.host.services())).find((s) => s.id === id)?.status).toBe('off');
      await control('start').click();
      await expect(control('status')).toHaveText(messages.en.listening);
      const connect = async () => {
        await app.evaluate(() => { delete (globalThis as { testClipboard?: string }).testClipboard; });
        await control('copy').click();
        await expect.poll(() => app.evaluate(() => !!(globalThis as { testClipboard?: string }).testClipboard)).toBe(true);
        return mockClient(app, id);
      };
      const first = await connect();
      await expect(control('status')).toHaveText(messages.en.connected);
      expect(await first.call('create_animation', { duration: 1 })).toBe('inactive');
      await page.evaluate(() => window.allay.settings.set({ language: 'zh-CN' }));
      await expect(control('status')).toHaveText(messages['zh-CN'].connected);
      await control('disconnect').click();
      await first.closed;
      await expect(control('status')).toHaveText(messages['zh-CN'].listening);
      const second = await connect();
      await expect(control('status')).toHaveText(messages['zh-CN'].connected);
      await control('stop').click();
      await second.closed;
      await expect(control('status')).toHaveText(messages['zh-CN'].off);
      await control('start').click();
      await expect(control('status')).toHaveText(messages['zh-CN'].listening);
      await devMode.click();
      await expect(control('status')).toHaveText(messages['zh-CN'].off);
      await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
    }
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-MCP 本次授权空白动画的形状、关键帧、本机预览像素、导出和撤权', async () => {
  test.setTimeout(240_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { page, app } = await launchApp(dir, {
    ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates'), ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg(),
  });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) {
      const root = join(ROOT, 'packages/optional');
      expect(existsSync(root) && readdirSync(root).some((id) => existsSync(join(root, id, 'src/service.ts')))).toBe(false);
      return;
    }
    const { id, messages } = entries[0]!;
    await page.evaluate(() => window.allay.settings.set({ devMode: true, language: 'en' }));
    await app.evaluate(({ dialog, clipboard }, text) => {
      const native = dialog as unknown as Record<string, unknown>;
      let grants = 0;
      let exports = 0;
      native.showMessageBox = async (_win: unknown, opts: { defaultId: number; cancelId: number; message: string; detail: string }) => {
        if (opts.defaultId !== 0 || opts.cancelId !== 0) throw new Error('Unsafe dialog default');
        let allow = opts.message === text.prompt || opts.message === text.copy;
        if (opts.message === text.grant && opts.detail === text.grantWarning) allow = ++grants > 1;
        if (opts.message === text.exportPrompt && opts.detail === text.exportWarning) allow = ++exports > 1;
        return { response: allow ? 1 : 0 };
      };
      clipboard.writeText = async (value: string) => { (globalThis as { testClipboard?: string }).testClipboard = value; };
    }, messages.en);
    const act = (action: 'start' | 'copy' | 'grant' | 'disconnect' | 'stop') => page.evaluate(({ id, action }) => window.allay.host.serviceAction(id, action), { id, action });
    await act('start');
    await act('copy');
    const first = await mockClient(app, id);
    const { call } = first;
    const create = () => call('create_animation', { duration: 1 });
    await act('grant');
    expect(await create()).toBe('inactive');
    await page.evaluate(() => window.__allayTest!.dispatch('settings', { page: 'developer' }));
    await page.getByTestId(`service-${id}-grant`).click();
    await expect(page.getByTestId(`service-${id}-status`)).toHaveText(messages.en.editing);
    await page.keyboard.press('Escape');
    expect(await create()).toEqual({ ok: true });
    expect(await create()).toBe('invalid');
    expect(await call('add_shape', { type: 'rect' })).toEqual({ layer: 'rect-1' });
    const layer = 'rect-1';
    expect(await call('edit_shape', { layer, width: 460, height: 300, color: '#ff0000' })).toEqual({ ok: true });
    for (const [t, v] of [[0, 0], [1, 700]]) {
      expect(await call('set_keyframe', { layer, prop: 'x', t, v, ease: 'linear' })).toEqual({ ok: true });
    }
    await page.waitForFunction(() => window.__allayTest!.previewUpToDate());
    await expect(page.getByTestId('preview-frame')).toBeVisible();
    for (const t of [0, 0.8]) {
      expect(await call('seek_preview', { t })).toEqual({ time: t });
      expect(await page.evaluate(() => window.__allayTest!.transport())).toMatchObject({ time: t, playing: false, duration: 1 });
      const pixel = await page.evaluate((at) => window.__allayTest!.previewPixel(at, 0.5, 0.5), t);
      if (!t) expect(pixel).toEqual([255, 0, 0, 255]);
      else expect(pixel[3]).toBe(0);
    }
    expect(await call('get_export')).toBe('unavailable');
    expect(await call('start_export')).toBe('unavailable');
    expect(await call('start_export')).toEqual({ ok: true });
    const snapshot = z.strictObject({ status: z.string(), progress: z.number() });
    snapshot.parse(await call('get_export'));
    expect(snapshot.parse(await call('cancel_export')).status).toBe('canceled');
    // 真正完成一次导出。客户端只拿到固定状态和进度；文件和像素只在本机由测试回读
    expect(await call('start_export')).toEqual({ ok: true });
    const final = async () => {
      for (;;) {
        const { status } = snapshot.parse(await call('get_export'));
        if (status === 'done' || status === 'failed' || status === 'canceled') return status;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    };
    // 失败原因只留在本机日志里，客户端看不到
    expect(await final(), readMainLog(dir).split(/\r?\n/).filter((line) => /export|ffmpeg/i.test(line)).slice(-20).join('\n')).toBe('done');
    expect(await call('get_export')).toEqual({ status: 'done', progress: 1 });
    const files = readdirSync(out).filter((name) => !name.endsWith('.partial'));
    expect(files).toHaveLength(1);
    const file = join(out, files[0]!);
    expect(statSync(file).size).toBeGreaterThan(0);
    const center = (frame: Buffer) => [...frame.subarray((540 * 1920 + 960) * 4, (540 * 1920 + 960) * 4 + 4)];
    const start = decodeFrame(file, 'rgba', 0);
    expect(start.length).toBe(1920 * 1080 * 4);
    const [r, g, b, a] = center(start);
    expect([r! > 245, g! < 10, b! < 10, a]).toEqual([true, true, true, 255]);
    expect(center(decodeFrame(file, 'rgba', 48))[3]).toBe(0);
    await page.evaluate(() => window.__allayTest!.dispatch('animAddLayer', { type: 'ellipse' }));
    const revision = () => page.evaluate(() => window.__allayTest!.project().revision);
    const before = await revision();
    expect(await call('add_shape', { type: 'line' })).toBe('inactive');
    await act('disconnect');
    await first.closed;
    await act('copy');
    const second = await mockClient(app, id);
    expect(await second.call('get_export')).toBe('inactive');
    await act('grant');
    expect(await second.call('create_animation', { duration: 1 })).toBe('inactive');
    expect(await revision()).toBe(before);
    await act('stop');
    await second.closed;
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
