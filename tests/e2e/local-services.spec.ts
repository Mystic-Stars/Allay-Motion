import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { z } from 'zod';
import { SdkMetadataSchema } from '../../apps/desktop/src/shared/local-services';
import { decodeFrame } from '../export/ffmpeg';
import { shaderFixture } from '../fixtures/shader-pack';
import { makeCatalogGame, solidPng } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, readMainLog, removeUserDataDir, requirePinnedFfmpeg, ROOT } from './helpers';

// 经 SSH 登录的会话里 Chromium 会关掉 WebGPU，要这几个开关（同 cover.spec.ts）
const WEBGPU_ARGS = process.env.ALLAY_ENGINE_WEBGPU === 'headless' ? ['--disable-gpu-compositing', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] : [];
const TOOLS = [
  'get_animation_format', 'get_animation', 'review_animation', 'create_animation', 'set_animation', 'update_animation', 'edit_layers', 'get_script_guide', 'get_script', 'set_script', 'bake_script', 'set_canvas', 'create_model', 'update_model', 'create_skin', 'update_skin', 'create_structure', 'update_structure', 'get_structure', 'list_structures', 'list_motions', 'save_motion', 'update_motion',
  'list_assets', 'render_frames', 'cancel_render', 'seek_preview', 'get_editor_state', 'select_layers', 'undo_last_edit', 'save_animation', 'start_export', 'get_export', 'cancel_export',
];
/** 透视镜头推近：两个关键帧 */
const POSE = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: 40 };
const CAMERA = { type: 'perspective', fov: 40, motion: { keys: [{ t: 0, ...POSE }, { t: 1, ...POSE, x: 60, yaw: 5 }] } };
const Failed = z.object({ error: z.string(), hint: z.string(), revision: z.number().optional(), issues: z.array(z.object({ path: z.string(), message: z.string() })).optional() });
const Content = z.array(z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }), z.object({ type: z.literal('image'), data: z.string(), mimeType: z.string() }),
]));

// 只启动本次本地构建的桥。配置由测试替身截获，不写系统剪贴板，也不启动第三方客户端。
async function mockClient(app: ElectronApplication, id: string, templateDev = false) {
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
    expect(listing.result.tools.map((tool) => tool.name)).toEqual(templateDev ? ['get_template_api', ...TOOLS] : TOOLS);
    send('tools/call', { name: 'get_template_api', arguments: {} }, 3);
    // 写模板用的工具只在开发模式打开时有
    if (templateDev) {
      const reply = z.object({ id: z.literal(3), result: z.object({ structuredContent: SdkMetadataSchema }) }).parse(await receive());
      expect(reply.result.structuredContent.members).toContain('ease');
    } else expect(await receive()).toMatchObject({ id: 3, error: { code: -32602 } });
    send('tools/call', { name: 'get_project' }, 4);
    expect(await receive()).toMatchObject({ id: 4, error: { code: -32602 } });
    let requestId = 4;
    const content = async (name: string, args: object = {}) => {
      send('tools/call', { name, arguments: args }, ++requestId);
      return z.object({ id: z.literal(requestId), result: z.object({ isError: z.boolean().optional(), content: Content }) }).parse(await receive()).result;
    };
    /** 成功时是结果，失败时只取错误码 */
    const call = async (name: string, args: object = {}): Promise<unknown> => {
      const { isError, content: [first] } = await content(name, args);
      if (first?.type !== 'text') throw new Error('Expected text');
      const value: unknown = JSON.parse(first.text);
      return isError ? Failed.parse(value).error : value;
    };
    const write = async (name: string, args: object) => z.object({ revision: z.number(), ids: z.array(z.string()).optional() }).parse(await call(name, args));
    const frames = async (args: object) => (await content('render_frames', args)).content.flatMap((c) => (c.type === 'image' ? [c] : []));
    return { closed, call, content, write, frames };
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
    const setDev = (devMode: boolean) => page.evaluate((on) => window.allay.settings.set({ devMode: on }), devMode);
    expect((await page.evaluate(() => window.allay.settings.get())).devMode).toBe(false);
    await page.evaluate(() => window.__allayTest!.dispatch('settings', { page: 'developer' }));
    await expect(page.getByTestId('settings-dev-mode')).toBeVisible();
    await expect(page.getByTestId('settings-tab-connections')).toHaveCount(services.length > 0 ? 1 : 0);
    if (services.length > 0) await page.getByTestId('settings-tab-connections').click();
    for (const { id, status, messages } of services) {
      expect(status).toBe('off');
      const control = (key: string) => page.getByTestId(`service-${id}-${key}`);
      await expect(control('status')).toHaveText(messages.en.off);
      await app.evaluate(({ dialog, clipboard }, translations) => {
        let approved = false;
        const native = dialog as unknown as Record<string, unknown>;
        // 第一次点“启动”时的确认框由测试按住，好看清等待时的提示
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
      await app.evaluate(({ dialog }) => {
        const native = dialog as unknown as Record<string, unknown>;
        const original = native.showMessageBox as (...args: unknown[]) => Promise<unknown>;
        native.showMessageBox = async (...args: unknown[]) => {
          native.showMessageBox = original;
          await new Promise<void>((resolve) => { (globalThis as { testAnswer?: () => void }).testAnswer = resolve; });
          return original(...args);
        };
      });
      await control('start').click();
      await expect(control('status')).toHaveText('Allow it in the window that just opened');
      await expect.poll(() => app.evaluate(() => typeof (globalThis as { testAnswer?: () => void }).testAnswer)).toBe('function');
      await app.evaluate(() => (globalThis as { testAnswer?: () => void }).testAnswer!());
      await expect(control('status')).toHaveText(messages.en.listening);
      const connect = async (templateDev = false) => {
        await app.evaluate(() => { delete (globalThis as { testClipboard?: string }).testClipboard; });
        await control('copy').click();
        await expect.poll(() => app.evaluate(() => !!(globalThis as { testClipboard?: string }).testClipboard)).toBe(true);
        return mockClient(app, id, templateDev);
      };
      const first = await connect();
      await expect(control('status')).toHaveText(messages.en.connected);
      expect(await first.call('create_animation', { duration: 1 })).toBe('inactive');
      await page.evaluate(() => window.allay.settings.set({ language: 'zh-CN' }));
      await expect(control('status')).toHaveText(messages['zh-CN'].connected);
      await control('disconnect').click();
      await first.closed;
      await expect(control('status')).toHaveText(messages['zh-CN'].listening);
      // 开发模式打开后多出写模板用的工具；开关它不影响已有的连接
      await setDev(true);
      const second = await connect(true);
      await setDev(false);
      await expect(control('status')).toHaveText(messages['zh-CN'].connected);
      await control('stop').click();
      await second.closed;
      await expect(control('status')).toHaveText(messages['zh-CN'].off);
      await control('start').click();
      await expect(control('status')).toHaveText(messages['zh-CN'].listening);
      await control('stop').click();
      await expect(control('status')).toHaveText(messages['zh-CN'].off);
      await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
    }
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-MCP 连接、授权、新建、加方块物品文字和镜头、取帧、再改、保存、导出和撤权', async () => {
  test.setTimeout(400_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { page, app } = await launchApp(dir, {
    ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates'), ALLAY_E2E_EXPORT_TARGET: out, ALLAY_E2E_PROJECT_PATH: join(dir, 'mcp.allay'), ALLAY_FFMPEG: requirePinnedFfmpeg(),
  }, { args: WEBGPU_ARGS });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) {
      const root = join(ROOT, 'packages/optional');
      expect(existsSync(root) && readdirSync(root).some((id) => existsSync(join(root, id, 'src/service.ts')))).toBe(false);
      return;
    }
    const { id, messages } = entries[0]!;
    await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
    await app.evaluate(({ dialog, clipboard }, text) => {
      const native = dialog as unknown as Record<string, unknown>;
      let grants = 0;
      let exports = 0;
      native.showMessageBox = async (_win: unknown, opts: { defaultId: number; cancelId: number; message: string; detail: string }) => {
        if (opts.defaultId !== 0 || opts.cancelId !== 0) throw new Error('Unsafe dialog default');
        let allow = opts.message === text.prompt || opts.message === text.copy;
        if ([text.grantNew, text.grantOpen.replace('{name}', 'Mine')].includes(opts.message) && opts.detail === text.grantWarning) allow = ++grants > 1;
        if (opts.message === text.exportPrompt && opts.detail === text.exportWarning) allow = ++exports > 1;
        return { response: allow ? 1 : 0 };
      };
      clipboard.writeText = async (value: string) => { (globalThis as { testClipboard?: string }).testClipboard = value; };
    }, messages.en);
    const act = (action: 'start' | 'copy' | 'grant' | 'revoke' | 'disconnect' | 'stop') => page.evaluate(({ id, action }) => window.allay.host.serviceAction(id, action), { id, action });
    await act('start');
    await act('copy');
    const first = await mockClient(app, id);
    const { call, content, write, frames } = first;
    const chip = page.getByTestId(`status-service-${id}`);
    await act('grant');
    expect(await call('create_animation', { duration: 1 })).toBe('inactive');
    expect(await call('get_animation')).toBe('inactive');
    await expect(chip).toHaveCount(0);
    await page.evaluate(() => window.__allayTest!.dispatch('settings', { page: 'connections' }));
    await page.getByTestId(`service-${id}-grant`).click();
    await expect(page.getByTestId(`service-${id}-status`)).toHaveText(messages.en.editing);
    await page.keyboard.press('Escape');
    await expect(chip).toContainText(messages.en.editing);

    // 格式和素材目录：编号都从连接里查
    expect(JSON.stringify(await call('get_animation_format'))).toContain('"camera"');
    expect(JSON.stringify(await call('get_animation_format', { layer: 'block' }))).toContain('"block"');
    const assets = async (kind: string, query: string) => z.object({ items: z.array(z.object({ id: z.string() })) }).parse(await call('list_assets', { kind, query })).items.map((i) => i.id);
    expect(await assets('block', 'minecraft:stone')).toContain('minecraft:stone');
    expect(await assets('item', 'diamond sword')).toContain('minecraft:diamond_sword');

    let { revision } = await write('create_animation', { name: 'Mine', duration: 1 });
    ({ revision } = await write('edit_layers', { revision, operations: [
      { op: 'add', layer: { id: 'cube', type: 'block', block: 'minecraft:stone', size: 300, props: { x: -400, rotX: 20, rotY: 45 } } },
      { op: 'add', layer: { id: 'sword', type: 'item', item: 'minecraft:diamond_sword', size: 300, props: { x: 400 } } },
      { op: 'add', layer: { id: 'title', type: 'text', text: 'Hello', size: 10 } },
      { op: 'setKey', id: 'title', prop: 'y', t: 0, v: -300, ease: 'cubicOut' }, { op: 'setKey', id: 'title', prop: 'y', t: 1, v: 300 },
    ] }));
    ({ revision } = await write('update_animation', { revision, changes: { camera: CAMERA } }));
    /** 每张图里不透明的像素数 */
    const coverage = (images: { data: string; mimeType: string }[]) => page.evaluate(async (list) => Promise.all(list.map(async ({ data, mimeType }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }));
      const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      g.drawImage(bitmap, 0, 0);
      const px = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let count = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]! > 200) count++;
      return { width: bitmap.width, height: bitmap.height, count };
    })), images);
    const shots = await frames({ times: [0, 0.9], maxEdge: 480 });
    const drawn = await coverage(shots);
    expect(drawn).toMatchObject([{ width: 480, height: 270 }, { width: 480, height: 270 }]);
    for (const { count } of drawn) expect(count).toBeGreaterThan(500);
    expect(shots[0]!.data).not.toBe(shots[1]!.data);
    const [solid] = await coverage(await frames({ times: [0], maxEdge: 160, background: '#00ff00' }));
    expect(solid!.count).toBe(160 * 90);

    // 再改：删掉方块后画面跟着变；有未保存修改时不能另建，保存后可以
    ({ revision } = await write('edit_layers', { revision, operations: [{ op: 'remove', id: 'cube' }] }));
    const [after] = await coverage(await frames({ times: [0], maxEdge: 480 }));
    expect(after!.count).toBeGreaterThan(0);
    expect(after!.count).toBeLessThan(drawn[0]!.count);
    // 三维场景：灯光、方块状态写得进去，画面跟着灯变亮
    expect(JSON.stringify(await call('get_animation_format', { layer: 'group' }))).toContain('"scene3d"');
    expect(JSON.stringify(await call('get_animation_format', { layer: 'light' }))).toContain('"castShadow"');
    ({ revision } = await write('edit_layers', { revision, operations: [
      { op: 'add', layer: { id: 'scene', type: 'group', composite: true, scene3d: true } },
      { op: 'add', layer: { id: 'stove', type: 'block', block: 'minecraft:furnace', state: { facing: 'south', lit: 'true' }, size: 300, parent: 'scene', props: { x: -400 } } },
      { op: 'add', layer: { id: 'sky', type: 'light', kind: 'ambient', parent: 'scene' } },
      { op: 'setKey', id: 'sky', prop: 'intensity', t: 0, v: 0 }, { op: 'setKey', id: 'sky', prop: 'intensity', t: 1, v: 1 },
    ] }));
    expect(await call('get_animation', { layers: ['stove', 'sky'] })).toMatchObject({ animation: { formatVersion: 3, layers: [{ state: { facing: 'south', lit: 'true' } }, { kind: 'ambient', parent: 'scene' }] } });
    const lit = await frames({ times: [0, 1], maxEdge: 480 });
    const peak = await page.evaluate(async (list) => Promise.all(list.map(async ({ data, mimeType }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }));
      const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      g.drawImage(bitmap, 0, 0);
      // 炉子那一块：画面中心往左 400 个设计单位
      const px = g.getImageData(Math.round(bitmap.width / 2 - 100) - 10, Math.round(bitmap.height / 2) - 10, 20, 20).data;
      return { bright: Math.max(...px.filter((_, i) => i % 4 !== 3)), alpha: Math.min(...px.filter((_, i) => i % 4 === 3)) };
    })), lit);
    expect(peak[0]).toEqual({ bright: 0, alpha: 255 });
    expect(peak[1]!.bright).toBeGreaterThan(60);

    // 换角度看这个场景：前后叠在一起的两块，正面是一块，右边和上面看得出是分开的；工程不变
    ({ revision } = await write('edit_layers', { revision, operations: [
      { op: 'add', layer: { id: 'far', type: 'block', block: 'minecraft:stone', size: 300, parent: 'scene', props: { x: -400, z: -1500 } } },
    ] }));
    const before = await call('get_animation');
    const columns = async (view: object) => (await page.evaluate(async (list) => Promise.all(list.map(async ({ data, mimeType }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }));
      const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      g.drawImage(bitmap, 0, 0);
      const { width, height } = bitmap;
      const px = g.getImageData(0, 0, width, height).data;
      const on = (x: number, y: number) => px[(y * width + x) * 4 + 3]! > 128;
      const runs = (n: number, m: number, at: (i: number, j: number) => boolean) => {
        let count = 0;
        for (let i = 0, was = false; i < n; i++) {
          const now = Array.from({ length: m }, (_, j) => at(i, j)).some(Boolean);
          if (now && !was) count++;
          was = now;
        }
        return count;
      };
      const edge = Array.from({ length: width }, (_, x) => on(x, 0) || on(x, height - 1)).some(Boolean) || Array.from({ length: height }, (_, y) => on(0, y) || on(width - 1, y)).some(Boolean);
      return { across: runs(width, height, on), down: runs(height, width, (y, x) => on(x, y)), edge };
    })), await frames({ times: [1], maxEdge: 320, view })))[0];
    expect(await columns({ from: 'front' })).toEqual({ across: 1, down: 1, edge: false });
    expect(await columns({ from: 'right' })).toEqual({ across: 2, down: 1, edge: false });
    expect(await columns({ from: 'top' })).toEqual({ across: 1, down: 2, edge: false });
    expect(await columns({ from: 'left', target: 'far', zoom: 0.5 })).toMatchObject({ down: 1 });
    expect(await call('render_frames', { times: [0], view: { from: 'top', target: 'title' } })).toBe('invalid');

    // 高质量渲染：没画完时给进度，接着问直到拿到画面；和实时的轮廓一样、像素不同；可以换角度；能取消；工程和预览不变
    const time = await page.evaluate(() => window.__allayTest!.transport().time);
    const Rendering = z.object({ rendering: z.object({ stage: z.enum(['prepare', 'trace', 'denoise']), progress: z.number().min(0).max(1) }), hint: z.string() });
    const high = async (args: object) => {
      for (let i = 0; i < 9; i++) {
        const { isError, content: [info, image] } = await content('render_frames', { times: [1], maxEdge: 320, quality: 'high', ...args });
        if (isError) throw new Error(info?.type === 'text' ? info.text : 'failed');
        if (image?.type === 'image') return image;
        Rendering.parse(info?.type === 'text' ? JSON.parse(info.text) : null);
      }
      throw new Error('high quality render did not finish');
    };
    for (const view of [undefined, { from: 'right' }]) {
      const [real] = await frames({ times: [1], maxEdge: 320, view });
      const traced = await high({ view });
      const [a, b] = await coverage([real!, traced]);
      expect(traced.data).not.toBe(real!.data);
      expect(b).toMatchObject({ width: a!.width, height: a!.height });
      expect(Math.abs(b!.count - a!.count)).toBeLessThan(a!.count * 0.03);
    }
    expect(await call('cancel_render')).toBe('unavailable');
    expect(await call('render_frames', { times: [0, 0.5, 1], quality: 'high' })).toBe('invalid');
    expect(await call('get_animation')).toEqual(before);
    expect(await page.evaluate(() => window.__allayTest!.transport())).toMatchObject({ time });
    expect(await call('create_animation', { duration: 1 })).toBe('unsaved');
    expect(await call('save_animation')).toEqual({ saved: true, unsaved: false });
    expect(existsSync(join(dir, 'mcp.allay'))).toBe(true);
    ({ revision } = await write('create_animation', { name: 'Mine', duration: 1 }));
    ({ revision } = await write('edit_layers', { revision, operations: [
      { op: 'add', layer: { id: 'rect-1', type: 'rect', width: 460, height: 300, color: '#ff0000' } },
      { op: 'setKey', id: 'rect-1', prop: 'x', t: 0, v: 0 }, { op: 'setKey', id: 'rect-1', prop: 'x', t: 1, v: 700 },
    ] }));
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
    // 用户手改不撤权，旧修订号的写入被拒绝，用户的改动还在
    await page.evaluate(() => window.__allayTest!.dispatch('animAddLayer', { type: 'ellipse' }));
    const rename = (at: number) => ({ revision: at, operations: [{ op: 'update', id: 'rect-1', fields: { name: 'Box' } }] });
    expect(await call('edit_layers', rename(revision))).toBe('conflict');
    const now = z.object({ revision: z.number(), animation: z.object({ layers: z.array(z.object({ id: z.string() })) }) }).parse(await call('get_animation'));
    expect(now.animation.layers.map((l) => l.id)).toEqual(['rect-1', 'ellipse-1']);
    await write('edit_layers', rename(now.revision));
    // 状态栏一键撤销，连接还在；重新授权已打开的动画，确认框写着它的名字
    await page.getByTestId(`status-service-${id}-revoke`).click();
    await expect(chip).toHaveCount(0);
    expect(await call('get_animation')).toBe('inactive');
    await act('grant');
    await expect(chip).toBeVisible();
    expect(await call('get_animation', { outline: true })).toHaveProperty('animation');
    // 换成别的动画立即撤销，状态跟着变
    await page.evaluate(() => window.__allayTest!.dispatch('undo'));
    expect(await call('get_animation', { outline: true })).toHaveProperty('animation');
    expect(await call('save_animation')).toEqual({ saved: true, unsaved: false });
    await page.evaluate(() => window.__allayTest!.dispatch('animNew', { name: 'Other' }));
    await expect(chip).toHaveCount(0);
    expect(await call('get_animation')).toBe('inactive');
    await act('disconnect');
    await first.closed;
    await act('stop');
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

/** 启动、复制配置、连上并授权；确认框都点“允许” */
async function grantedClient(app: ElectronApplication, page: Page, id: string) {
  await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
  await app.evaluate(({ dialog, clipboard }) => {
    (dialog as unknown as Record<string, unknown>).showMessageBox = async () => ({ response: 1 });
    clipboard.writeText = async (value: string) => { (globalThis as { testClipboard?: string }).testClipboard = value; };
  });
  const act = (action: 'start' | 'copy' | 'grant' | 'revoke') => page.evaluate(({ id, action }) => window.allay.host.serviceAction(id, action), { id, action });
  await act('start');
  await act('copy');
  const client = await mockClient(app, id);
  await act('grant');
  return { client, act };
}

test('T-MCP-REVIEW 授权检查能分页定位越界图层，不泄露名称、不改动工程，撤权后不可再查', async () => {
  const dir = makeUserDataDir();
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates') });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) {
      const root = join(ROOT, 'packages/optional');
      expect(existsSync(root) && readdirSync(root).some((id) => existsSync(join(root, id, 'src/service.ts')))).toBe(false);
      return;
    }
    const { client: { call, write }, act } = await grantedClient(app, page, entries[0]!.id);
    const created = await write('create_animation', { duration: 2, name: 'Private project' });
    const { revision } = await write('edit_layers', { revision: created.revision, operations: [
      { op: 'add', layer: { id: 'a', type: 'player', name: 'Private one', props: { x: 5000 } } },
      { op: 'add', layer: { id: 'b', type: 'player', name: 'Private two', from: 0.5, props: { x: -5000 } } },
    ] });
    const before = await call('get_animation');
    expect(await call('review_animation', { revision: created.revision })).toBe('conflict');
    expect(await call('review_animation', { apply: true })).toBe('invalid');
    const first = await call('review_animation', { limit: 1 });
    const second = await call('review_animation', { revision, offset: 1, limit: 1 });
    expect(first).toMatchObject({ revision, total: 2, issues: [{ index: 0, code: 'outside', at: 0, layer: 'a', verified: false }] });
    expect(second).toMatchObject({ revision, total: 2, issues: [{ index: 1, code: 'outside', at: 0.5, layer: 'b', verified: false }] });
    expect(JSON.stringify([first, second])).not.toContain('Private');
    expect(await call('get_animation')).toEqual(before);
    await expect(page.getByTestId('quality-dialog')).toHaveCount(0);
    expect(await call('select_layers', { ids: ['b'], t: 0.5 })).toMatchObject({ selectedCount: 1, time: 0.5 });
    expect(await call('get_editor_state')).toMatchObject({ revision, selected: ['b'], time: 0.5, canUndo: true });
    await act('revoke');
    expect(await call('review_animation')).toBe('inactive');
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-MCP 保存对话框开着时撤销授权，选完位置也不写文件', async () => {
  const dir = makeUserDataDir();
  const file = join(dir, 'revoked.allay');
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates') });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) return;
    await app.evaluate(({ dialog }, path) => {
      const state = globalThis as { pickFile?: () => void };
      (dialog as unknown as Record<string, unknown>).showSaveDialog = () => new Promise((resolve) => { state.pickFile = () => resolve({ canceled: false, filePath: path }); });
    }, file);
    const { client, act } = await grantedClient(app, page, entries[0]!.id);
    await client.write('create_animation', { duration: 1 });
    const save = async (revoke: boolean) => {
      await app.evaluate(() => { delete (globalThis as { pickFile?: () => void }).pickFile; });
      const result = client.call('save_animation');
      await expect.poll(() => app.evaluate(() => !!(globalThis as { pickFile?: () => void }).pickFile)).toBe(true);
      if (revoke) await act('revoke');
      await app.evaluate(() => (globalThis as { pickFile?: () => void }).pickFile!());
      return result;
    };
    expect(await save(true)).toBe('inactive');
    // 重新授权后同样的步骤能存下来，说明上一次确实是被拦住的
    expect(existsSync(file)).toBe(false);
    await act('grant');
    expect(await save(false)).toEqual({ saved: true, unsaved: false });
    expect(existsSync(file)).toBe(true);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-MDL-52 用方块拼一个酒杯放进动画，取帧看得到，再改颜色', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates') });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) return;
    const { client: { call, write, frames } } = await grantedClient(app, page, entries[0]!.id);
    let { revision } = await write('create_animation', { duration: 1 });
    const glass = (wine: string) => [
      { name: 'foot', from: [-4, 0, -4], size: [8, 1, 8], color: '#DDEEFF' },
      { name: 'stem', from: [-1, 1, -1], size: [2, 7, 2], color: '#DDEEFF' },
      { name: 'wine', from: [-3, 9, -3], size: [6, 5, 6], color: wine },
      { name: 'bowl', from: [-4, 8, -4], size: [8, 9, 8], color: '#CCEEFF60', faces: { top: '#00000000', front: ['wwwwwwww', ...Array.from({ length: 8 }, () => 'g......g')] } },
    ];
    const palette = { w: '#FFFFFF', g: '#CCEEFF60' };
    ({ revision } = await write('create_model', { revision, name: 'Glass', palette, boxes: glass('#C02030'), layer: { id: 'glass', size: 800, props: { y: -400, rotX: 15, rotY: 30 } } }));
    /** 不透明、明显偏某个颜色的像素数 */
    const tint = async () => {
      const [image] = await frames({ times: [0], maxEdge: 480 });
      if (process.env.ALLAY_GLASS_SHOT) writeFileSync(process.env.ALLAY_GLASS_SHOT, Buffer.from(image!.data, 'base64'));
      return page.evaluate(async ({ data, mimeType }) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }));
        const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        g.drawImage(bitmap, 0, 0);
        const px = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
        const out = { red: 0, blue: 0, all: 0 };
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3]! < 200) continue;
          out.all++;
          if (px[i]! > px[i + 2]! + 60) out.red++;
          if (px[i + 2]! > px[i]! + 60) out.blue++;
        }
        return out;
      }, image!);
    };
    const red = await tint();
    expect(red.red).toBeGreaterThan(200);
    expect(red.all).toBeGreaterThan(red.red + 200);
    expect(red.blue).toBe(0);
    ({ revision } = await write('update_model', { revision, id: 'glass', palette, boxes: glass('#2030C0') }));
    const blue = await tint();
    expect(blue.blue).toBeGreaterThan(200);
    expect(blue.red).toBe(0);
    const text = JSON.stringify(await call('get_animation'));
    expect(text).toMatch(/local:media-\d/);
    expect(text).not.toMatch(/[0-9a-f]{64}/);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-STR-MCP-4 用方块搭一个结构放进动画：左右前后和写的一致，再改一格画面跟着变', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const faces = Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#all', cullface: f }]));
  makeCatalogGame(join(dir, 'game', '.minecraft'), '1.21.1', '2024-08-08T00:00:00+00:00', Object.entries({ red: '#FF0000', green: '#00FF00', blue: '#0000FF' }).flatMap(([name, color]) => [
    { name: `assets/minecraft/textures/block/${name}_wool.png`, data: solidPng(color) },
    { name: `assets/minecraft/blockstates/${name}_wool.json`, data: JSON.stringify({ variants: { '': { model: `minecraft:block/${name}_wool` } } }) },
    { name: `assets/minecraft/models/block/${name}_wool.json`, data: JSON.stringify({ textures: { all: `minecraft:block/${name}_wool` }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces }] }) },
  ]));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, resources: { vanilla: { consent: true, enabled: true, dir: null }, packs: [] } }));
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates'), ALLAY_E2E_GAME_APPDATA: join(dir, 'game') });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) return;
    const { client: { call, write, frames }, act } = await grantedClient(app, page, entries[0]!.id);
    await expect.poll(() => page.evaluate(() => { const s = window.__allayTest!.resourceState(); return s?.detecting === false && s.hasAssets; }), { timeout: 30_000 }).toBe(true);
    await write('create_animation', { duration: 1 });
    const Made = z.object({ structure: z.string(), revision: z.number().optional() });
    const build = (name: string, args: object) => call(name, args).then((r) => Made.parse(r));
    // 左后红（两格高）、右后蓝、左前绿：绿的挡住红的下面一格
    const { structure } = await build('create_structure', { name: 'Test', size: [2, 2, 2], palette: { r: 'red_wool', b: 'blue_wool', g: 'green_wool' }, steps: [{ op: 'rows', at: [0, 0, 0], layers: [['rb', 'g.'], ['r.', '..']] }] });
    const { revision } = await write('edit_layers', { revision: Number((await call('get_animation') as { revision: number }).revision), operations: [{ op: 'add', layer: { id: 's', type: 'structure', structure, size: 300, props: { y: -300 } } }] });
    const colors = async () => {
      const [image] = await frames({ times: [0], maxEdge: 480 });
      return page.evaluate(async ({ data, mimeType }) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }));
        const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        g.drawImage(bitmap, 0, 0);
        const unit = Math.min(bitmap.width, bitmap.height) / 1080;
        const at = (x: number, y: number) => {
          const [r, gr, b, a] = g.getImageData(Math.round(bitmap.width / 2 + x * unit), Math.round(bitmap.height / 2 - y * unit), 1, 1).data;
          if (a! < 200) return 'none';
          return r! > gr! && r! > b! ? 'red' : gr! > b! ? 'green' : 'blue';
        };
        return [at(-150, 150), at(150, 150), at(-150, -150), at(150, -150)];
      }, image!);
    };
    expect(await colors()).toEqual(['red', 'none', 'green', 'blue']);
    await build('update_structure', { revision, structure, steps: [{ op: 'place', block: 'blue_wool', at: [[0, 0, 1]] }, { op: 'place', block: 'green_wool', at: [[1, 1, 0]] }] });
    expect(await colors()).toEqual(['red', 'green', 'blue', 'blue']);
    expect(await call('list_structures')).toMatchObject({ structures: [{ blocks: 5, editable: true, used: true }, { blocks: 4, editable: true, used: false }] });
    // 没存过文件的：正常退出后库里不剩
    await act('revoke');
  } finally {
    await app.close();
    expect(existsSync(join(dir, 'structures', 'index.json')) ? readFileSync(join(dir, 'structures', 'index.json'), 'utf8').includes('draft') : false).toBe(false);
    removeUserDataDir(dir);
  }
});

test('T-ANIM-189 用脚本让 100 个方块飞：试跑、写入、取连续帧，转成关键帧后画面对得上，能撤销', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const faces = Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#all', cullface: f }]));
  makeCatalogGame(join(dir, 'game', '.minecraft'), '1.21.1', '2024-08-08T00:00:00+00:00', Object.entries({ red: '#E05050', lime: '#70D050', blue: '#4070E0' }).flatMap(([name, color]) => [
    { name: `assets/minecraft/textures/block/${name}_wool.png`, data: solidPng(color) },
    { name: `assets/minecraft/blockstates/${name}_wool.json`, data: JSON.stringify({ variants: { '': { model: `minecraft:block/${name}_wool` } } }) },
    { name: `assets/minecraft/models/block/${name}_wool.json`, data: JSON.stringify({ textures: { all: `minecraft:block/${name}_wool` }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces }] }) },
  ]));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, resources: { vanilla: { consent: true, enabled: true, dir: null }, packs: [] } }));
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates'), ALLAY_E2E_GAME_APPDATA: join(dir, 'game') });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) return;
    const { client: { call, content, write, frames } } = await grantedClient(app, page, entries[0]!.id);
    await expect.poll(() => page.evaluate(() => { const s = window.__allayTest!.resourceState(); return s?.detecting === false && s.hasAssets; }), { timeout: 30_000 }).toBe(true);
    let { revision } = await write('create_animation', { duration: 2 });
    ({ revision } = await write('edit_layers', { revision, operations: [{ op: 'add', layer: { id: 'cube', type: 'block', block: 'minecraft:red_wool', size: 70 } }] }));
    ({ revision } = await write('update_animation', { revision, changes: { camera: { type: 'perspective', fov: 40 } } }));
    expect(z.object({ guide: z.object({ examples: z.record(z.string(), z.string()) }) }).parse(await call('get_script_guide')).guide.examples.swarm).toContain('copies(');

    const code = `const all = copies('cube', 100, { blocks: ['minecraft:red_wool', 'minecraft:lime_wool', 'minecraft:blue_wool'] });
const speed = param('speed', 1, { min: 0, max: 4 });
onFrame((t) => {
  for (const c of all) {
    const a = c.index / c.count * Math.PI * 6 + t * speed * 1.5;
    const r = 180 + 420 * random(c.index);
    c.set({ x: Math.cos(a) * r, y: Math.sin(a * 2 + c.index) * r * 0.6, z: Math.sin(a) * r, rotX: t * 60 + c.index * 7, rotY: t * 90 + c.index * 20 });
  }
});`;
    // 跑起来才知道的错：第 6 行，什么都没改
    const { content: [first] } = await content('set_script', { revision, dryRun: true, code: code.replace('random(c.index)', 'c.radius.value') });
    expect(JSON.parse((first as { text: string }).text)).toMatchObject({ error: 'invalid', issues: [{ path: 'code', message: expect.stringMatching(/^line 6, column \d+: /) }] });
    expect(await call('get_script')).toMatchObject({ revision, status: 'none' });
    const Ran = z.object({ revision: z.number(), msPerFrame: z.number(), controls: z.record(z.string(), z.array(z.string())) });
    expect(Ran.parse(await call('set_script', { revision, dryRun: true, code })).revision).toBe(revision);
    const wrote = Ran.parse(await call('set_script', { revision, code }));
    expect(wrote.controls.cube!.sort()).toEqual(['rotX', 'rotY', 'x', 'y', 'z']);
    expect(await call('get_script')).toMatchObject({ status: 'running', params: [{ key: 'speed', value: 1 }] });

    const times = [0.8, 0.9, 1, 1.1, 1.2, 1.3];
    const shots = async (name: string) => {
      const images = await frames({ times, maxEdge: 480, background: '#101418' });
      if (process.env.ALLAY_SHOT) images.forEach((im, i) => writeFileSync(join(process.env.ALLAY_SHOT!, `mcp-${name}-${i}.png`), Buffer.from(im.data, 'base64')));
      return images;
    };
    const scripted = await shots('script');
    expect(new Set(scripted.map((f) => f.data)).size).toBe(times.length);
    const baked = z.object({ revision: z.number(), keys: z.number(), bakedLayers: z.number() }).parse(await call('bake_script', { revision: wrote.revision }));
    expect(baked.bakedLayers).toBe(100);
    expect(await call('get_script')).toMatchObject({ code: null });
    // 差别只在方块的边上：半个像素以内的误差
    const off = await page.evaluate(async (pairs) => {
      const pixels = async (im: { data: string; mimeType: string }) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(im.data), (c) => c.charCodeAt(0))], { type: im.mimeType }));
        const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        g.drawImage(bitmap, 0, 0);
        return g.getImageData(0, 0, bitmap.width, bitmap.height).data;
      };
      return Promise.all(pairs.map(async ([a, b]) => {
        const [x, y] = [await pixels(a!), await pixels(b!)];
        let far = 0;
        for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i]! - y[i]!) + Math.abs(x[i + 1]! - y[i + 1]!) + Math.abs(x[i + 2]! - y[i + 2]!) > 60) far++;
        return far / (x.length / 4);
      }));
    }, (await shots('baked')).map((b, i) => [scripted[i]!, b]));
    for (const share of off) expect(share).toBeLessThan(0.01);
    expect(await call('undo_last_edit', { revision: baked.revision })).toHaveProperty('revision');
    expect(await call('get_script')).toMatchObject({ code });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-MCP 开着光影取帧：和关着时不同，连续取两次一致', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  // 自制的光影夹具，放进隔离的游戏目录
  const root = join(dir, 'game', '.minecraft', 'shaderpacks', 'Prism', 'shaders');
  mkdirSync(root, { recursive: true });
  for (const [name, content] of Object.entries(shaderFixture().data.files)) writeFileSync(join(root, name), content);
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates'), ALLAY_E2E_GAME_APPDATA: join(dir, 'game') });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) return;
    const { client: { write, frames } } = await grantedClient(app, page, entries[0]!.id);
    const { revision } = await write('create_animation', { duration: 1 });
    await write('edit_layers', { revision, operations: [{ op: 'add', layer: { type: 'block', block: 'minecraft:stone', size: 400, props: { rotX: 20, rotY: 45 } } }] });
    const shot = async () => {
      const images = await frames({ times: [0, 0.5], maxEdge: 320 });
      expect(images).toHaveLength(2);
      return images.map((image) => image.data);
    };
    const off = await shot();
    expect(await shot()).toEqual(off);
    await page.getByTestId('shaders-button').click();
    await page.getByTestId('shader-pack-list').getByRole('radio', { name: 'Prism' }).press('Space');
    await expect(page.getByTestId('shaders-button')).toHaveAttribute('data-state-on', 'true', { timeout: 30_000 });
    await expect(page.getByTestId('shader-issue')).toHaveCount(0);
    const on = await shot();
    on.forEach((data, i) => expect(data).not.toBe(off[i]));
    expect(await shot()).toEqual(on);
    // 关掉以后回到原来的画面，说明差别只来自光影
    await page.getByTestId('shader-enabled').click();
    await expect(page.getByTestId('shaders-button')).not.toHaveAttribute('data-state-on', 'true');
    expect(await shot()).toEqual(off);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-MCP-SKIN-3 画一张皮肤给玩家穿上，取帧看得到，重画跟着变；皮肤库里有，右键能接着画', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates') });
  try {
    const entries = await page.evaluate(() => window.allay.host.services());
    test.skip(entries.length === 0, '没有装 MCP 模块');
    const { client: { call, write, frames } } = await grantedClient(app, page, entries[0]!.id);
    const start = await write('create_animation', { duration: 1 });
    // 全身一种颜色，脸另一种，外层不画
    const outer = (x: number, y: number) => (y < 16 ? x >= 32 : (y >= 32 && y < 48) || (y >= 48 && (x < 16 || x >= 48)));
    const pixels = Array.from({ length: 64 }, (_, y) => Array.from({ length: 64 }, (_, x) => (outer(x, y) ? '.' : x >= 8 && x < 16 && y >= 8 && y < 16 ? 'f' : 'b')).join(''));
    const Skin = z.object({ skin: z.object({ source: z.literal('user'), id: z.string().regex(/^local:/), model: z.literal('wide') }), revision: z.number().optional() });
    const made = Skin.parse(await call('create_skin', { name: 'Robot hero', palette: { f: '#F0D000', b: '#C02030' }, pixels }));
    const { revision } = await write('edit_layers', { revision: start.revision, operations: [{ op: 'add', layer: { id: 'hero', type: 'player', action: 'still', size: 420, skin: made.skin } }] });
    const colors = async () => {
      const [image] = await frames({ times: [0], maxEdge: 480 });
      if (process.env.ALLAY_SKIN_SHOT) writeFileSync(process.env.ALLAY_SKIN_SHOT, Buffer.from(image!.data, 'base64'));
      return page.evaluate(async ({ data, mimeType }) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }));
        const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        g.drawImage(bitmap, 0, 0);
        const px = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
        const out = { face: 0, red: 0, blue: 0 };
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3]! < 200) continue;
          const [r, gr, b] = [px[i]!, px[i + 1]!, px[i + 2]!];
          if (r > b + 60 && gr > b + 60) out.face++;
          else if (r > b + 60) out.red++;
          else if (b > r + 60) out.blue++;
        }
        return out;
      }, image!);
    };
    const first = await colors();
    expect(first.face).toBeGreaterThan(100);
    expect(first.red).toBeGreaterThan(first.face);
    expect(first.blue).toBe(0);
    Skin.parse(await call('update_skin', { revision, skin: made.skin.id, palette: { f: '#F0D000', b: '#2030C0' }, pixels }));
    const second = await colors();
    expect(second.blue).toBeGreaterThan(second.face);
    expect(second.red).toBe(0);
    expect(new Set((await page.evaluate(() => window.allay.skins!.list())).map((s) => s.name))).toEqual(new Set(['Robot hero']));

    const box = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.getByTestId('anim-menu-edit-skin').click();
    await expect(page.getByTestId('skin-paint-panel')).toBeVisible();
    expect(await page.getByTestId('skin-paint-map').evaluate((el) => [...(el as HTMLCanvasElement).getContext('2d')!.getImageData(20, 20, 1, 1).data])).toEqual([32, 48, 192, 255]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-MCP-TRACE 只显示半透明光标，核对落点、焦点、拒绝、减少动效及断开清空', async () => {
  const dir = makeUserDataDir();
  const { page, app } = await launchApp(dir, { ALLAY_E2E_TEMPLATES_DIR: join(dir, 'empty-templates') });
  try {
    await page.setViewportSize({ width: 1120, height: 700 });
    const entries = await page.evaluate(() => window.allay.host.services());
    if (!entries.length) {
      const root = join(ROOT, 'packages/optional');
      expect(existsSync(root) && readdirSync(root).some((id) => existsSync(join(root, id, 'src/service.ts')))).toBe(false);
      await expect(page.getByTestId('settings-agent-activity')).toHaveCount(0);
      return;
    }
    const { id } = entries[0]!;
    const { client, act } = await grantedClient(app, page, id);
    await page.evaluate(() => window.allay.settings.set({ reducedMotion: 'off' }));
    const { revision } = await client.write('create_animation', { name: 'Test', duration: 2 });
    const pointer = page.getByTestId('agent-pointer');
    const revoke = page.getByTestId(`status-service-${id}-revoke`);
    const extras = page.locator('[data-testid="agent-control-edge"], [data-testid^="agent-trail"], [data-testid^="agent-style-"], [data-testid="agent-notice"], .agent-trace, .agent-contact, .agent-caption');
    const toggle = async (value: boolean) => {
      await page.evaluate(() => window.__allayTest!.dispatch('settings', { page: 'connections' }));
      const button = page.getByTestId('settings-agent-activity');
      await expect(button).toHaveAttribute('aria-checked', String(!value));
      if (!value) {
        expect(await client.call('get_editor_state')).toBe('inactive');
        await expect(pointer).toHaveAttribute('data-tool', 'get_editor_state');
        const dialogLayer = await page.getByTestId('settings-dialog').evaluate((el) => Number(getComputedStyle(el).zIndex));
        expect(await pointer.evaluate((el) => Number(getComputedStyle(el).zIndex))).toBeLessThan(dialogLayer);
        await expect(pointer).toHaveAttribute('data-target', 'station');
      }
      await button.click();
      await expect(button).toHaveAttribute('aria-checked', String(value));
      await expect.poll(() => page.evaluate(async () => (await window.allay.settings.get()).showAgentActivity)).toBe(value);
      await expect(extras).toHaveCount(0);
      await expect(pointer).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(button).toHaveCount(0);
    };
    await expect(pointer).toHaveCount(0);
    await toggle(true);
    await revoke.focus();
    await client.call('get_editor_state');
    await expect(pointer).toHaveAttribute('data-phase', 'ok');
    await expect(pointer).toHaveAttribute('data-target', 'station');
    await expect(pointer).toHaveAttribute('data-motion', 'active');
    await expect(pointer).toHaveCSS('pointer-events', 'none');
    await expect(pointer).toHaveAttribute('aria-hidden', 'true');
    await expect(pointer).toHaveText('');
    await expect(revoke).toBeFocused();
    const first = await pointer.getAttribute('data-sequence');
    await client.write('edit_layers', { revision, operations: [
      { op: 'add', layer: { id: 'private-layer', type: 'rect', name: 'Private layer', width: 350, height: 180, color: '#ff0000' } },
      { op: 'setKey', id: 'private-layer', prop: 'y', t: 0, v: 50 },
    ] });
    await expect(pointer).toHaveAttribute('data-tool', 'edit_layers');
    await expect(pointer).toHaveAttribute('data-phase', 'ok');
    expect(await pointer.getAttribute('data-sequence')).not.toBe(first);
    await expect(pointer).toHaveAttribute('data-target', 'keyframe');
    await expect(pointer).toHaveAttribute('data-settled', 'true');
    await expect(pointer).toHaveCSS('opacity', '1');
    await expect(pointer.locator('path')).toHaveCount(1);
    await expect(pointer.locator('circle, text, rect, image, animate, use')).toHaveCount(0);
    const alpha = await pointer.locator('stop').evaluateAll((stops) => stops.map((el) => Number(getComputedStyle(el).stopOpacity)));
    expect(alpha.length).toBeGreaterThan(1);
    expect(alpha.every((a) => a > 0 && a < 1)).toBe(true);
    expect(await pointer.evaluate((el) => el.outerHTML)).not.toMatch(/private-layer|Private layer/);
    const landing = await pointer.evaluate((element) => {
      const key = document.querySelector('[data-key-layer="private-layer"][data-key-t="0"]')!.getBoundingClientRect();
      const tip = element.querySelector('path')!.getScreenCTM()!;
      const hit = document.elementFromPoint(tip.e + 5, tip.f + 5);
      return { distance: Math.hypot(tip.e - key.left - key.width / 2, tip.f - key.top - key.height / 2), blocked: element.contains(hit) };
    });
    expect(landing.distance).toBeLessThan(1);
    expect(landing.blocked).toBe(false);
    await expect(extras).toHaveCount(0);
    await expect(revoke).toBeInViewport();
    // 隐藏窗口中 CDP 截图可能落后于合成层，用原生窗口直接读取光标落定后的画面。
    const cursorPng = await app.evaluate(async ({ BrowserWindow }) => {
      const image = await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(undefined, { stayHidden: true });
      if (image.isEmpty()) throw new Error('empty cursor snapshot');
      return image.toPNG().toString('base64');
    });
    writeFileSync(test.info().outputPath('agent-cursor.png'), Buffer.from(cursorPng, 'base64'));
    await client.call('select_layers', { ids: ['private-layer'], workspace: 'animate' });
    await expect(pointer).toHaveAttribute('data-tool', 'select_layers');
    await expect(pointer).toHaveAttribute('data-target', 'layer');
    await expect(pointer).toHaveCount(1);
    await expect(pointer).toHaveCount(0);

    // 等待用户确认时能看到实际导出位置。拒绝后光标离开导出控件，不能越过授权。
    await app.evaluate(({ dialog }) => {
      (dialog as unknown as Record<string, unknown>).showMessageBox = () => new Promise((resolve) => {
        (globalThis as { declineExport?: () => void }).declineExport = () => resolve({ response: 0 });
      });
    });
    const requested = client.call('start_export');
    await expect.poll(() => app.evaluate(() => !!(globalThis as { declineExport?: () => void }).declineExport)).toBe(true);
    await expect(pointer).toHaveAttribute('data-tool', 'start_export');
    await expect(pointer).toHaveAttribute('data-phase', 'running');
    await expect(pointer).toHaveAttribute('data-target', 'export');
    await expect(pointer).toHaveAttribute('data-settled', 'true');
    await expect(pointer).toHaveCSS('opacity', '1');
    await expect(extras).toHaveCount(0);
    await app.evaluate(() => (globalThis as { declineExport?: () => void }).declineExport!());
    expect(await requested).toBe('unavailable');
    await expect(pointer).toHaveAttribute('data-phase', 'denied');
    await expect(pointer).toHaveAttribute('data-target', 'station');
    await page.evaluate(() => window.allay.settings.set({ language: 'zh-CN', reducedMotion: 'on' }));
    await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
    await client.call('seek_preview', { t: 0.5 });
    await expect(pointer).toHaveAttribute('data-tool', 'seek_preview');
    await expect(pointer).toHaveAttribute('data-phase', 'ok');
    await expect(pointer).toHaveAttribute('data-target', 'playhead');
    await expect(pointer).toHaveAttribute('data-motion', 'reduced');
    await expect(pointer).toHaveAttribute('data-settled', 'true');
    await expect(pointer).toHaveCSS('opacity', '1');
    const still = await pointer.evaluate(async (el) => {
      const pose = () => getComputedStyle(el).transform;
      const before = pose();
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return before === pose();
    });
    expect(still).toBe(true);
    await act('revoke');
    expect(await client.call('get_animation')).toBe('inactive');
    await expect(pointer).toHaveAttribute('data-tool', 'get_animation');
    await expect(pointer).toHaveAttribute('data-phase', 'denied');
    await expect(pointer).toHaveAttribute('data-target', 'station');
    await toggle(false);
    expect(await client.call('get_editor_state')).toBe('inactive');
    await expect(pointer).toHaveCount(0);
    await toggle(true);
    await client.call('get_editor_state');
    await expect(pointer).toHaveAttribute('data-phase', 'denied');
    await page.evaluate((id) => window.allay.host.serviceAction(id, 'disconnect'), id);
    await client.closed;
    await expect(pointer).toHaveCount(0);
    await expect(extras).toHaveCount(0);
    await page.evaluate((id) => window.allay.host.serviceAction(id, 'stop'), id);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
