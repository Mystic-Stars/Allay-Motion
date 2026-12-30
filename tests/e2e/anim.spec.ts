import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, ROOT, type Launched } from './helpers';

// 2026-11 反馈：开发模式、内嵌代码编辑器、动画工作区（docs/animation-editor.md；docs/decisions.md“2026-11 反馈”）。
// 判定用状态轮询（预览是否就绪、热重载完成的次数、画面哈希），不依赖固定的等待时间。窗口不显示、不抢焦点。

/**
 * 代码编辑器是可选模块（packages/optional/code-editor），pnpm check:removable 会把它拆掉再跑这些测试。
 * 期望值看构建时的目录里有没有它，不看应用自己报的结果：模块在而应用没认出来时照样失败
 */
const HAS_CODE_EDITOR = existsSync(join(ROOT, 'packages/optional/code-editor/package.json'));

let launched: Launched | null = null;
let dir = '';

test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(dir);
});

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}

const hash = (page: Page, t: number) => page.evaluate((x) => window.__allayTest!.previewHash(x), t);

async function animText(page: Page): Promise<{ text: string; revision: number; valid: boolean }> {
  return (await dispatch(page, 'animGet')) as { text: string; revision: number; valid: boolean };
}

test('T-DEV-6 开发模式有固定的位置：视图菜单开关、状态栏指示、左栏“开发”页；代码编辑器随它启用，改用户模板的代码保存后热重载', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  // 关着时界面和以前一样
  await expect(page.getByTestId('status-dev-mode')).toHaveCount(0);
  await expect(page.getByTestId('left-tab-dev')).toHaveCount(0);
  const modules = await page.evaluate(() => window.__allayTest!.optionalModules());
  expect(modules.active).toEqual([]);
  expect(modules.available.includes('code-editor')).toBe(HAS_CODE_EDITOR);

  await page.getByRole('button', { name: /^(视图|View)$/ }).click();
  await page.getByTestId('menu-dev-mode').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('status-dev-mode')).toBeVisible();
  await expect(page.getByTestId('left-tab-dev')).toBeVisible();
  await expect(page.getByTestId('dev-panel')).toBeVisible();
  if (HAS_CODE_EDITOR) await page.waitForFunction(() => window.__allayTest!.optionalModules().active.includes('code-editor'), undefined, { timeout: 15_000 });
  await expect(page.getByTestId('dev-current-kind')).toHaveAttribute('data-kind', 'builtin');

  // 复制内置模板 → 在应用里打开代码 → 改一行保存 → 热重载
  await page.getByTestId('dev-action-copyBuiltinTemplate').click();
  await page.waitForFunction(() => window.__allayTest!.project().ref?.id.startsWith('user.') === true && window.__allayTest!.previewUpToDate(), undefined, { timeout: 30_000 });
  const before = await page.evaluate(() => window.__allayTest!.devState().reloads);
  if (HAS_CODE_EDITOR) {
    await page.getByTestId('dev-tool-code-editor.open').click();
    const panel = page.getByTestId('code-editor-panel');
    await expect(panel).toHaveAttribute('data-status', 'saved', { timeout: 15_000 });
    await panel.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n// edited in app\n');
    await expect(panel).toHaveAttribute('data-status', 'unsaved');
    await page.keyboard.press('Control+s');
    await expect(panel).toHaveAttribute('data-status', 'saved', { timeout: 10_000 });
  } else {
    // 模块不在：没有打开代码的入口，开发模式照常可用，用外部编辑器改文件也热重载
    await expect(page.getByTestId('dev-tool-code-editor.open')).toHaveCount(0);
    const ref = await page.evaluate(() => window.__allayTest!.project().ref!);
    const file = join(dir, 'templates', ref.id, ref.version, 'template.js');
    writeFileSync(`${file}.tmp`, `${readFileSync(file, 'utf8')}\n// edited outside\n`);
    renameSync(`${file}.tmp`, file);
  }
  await page.waitForFunction((n) => window.__allayTest!.devState().reloads > n && window.__allayTest!.devState().phase === 'idle', before, { timeout: 10_000 });
  expect((await page.evaluate(() => window.__allayTest!.devState())).last?.ok).toBe(true);

  // 关掉开发模式：模块停用，面板和指示都撤掉
  await page.getByRole('button', { name: /^(视图|View)$/ }).click();
  await page.getByTestId('menu-dev-mode').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__allayTest!.optionalModules().active.length === 0, undefined, { timeout: 10_000 });
  await expect(page.getByTestId('code-editor-panel')).toHaveCount(0);
  await expect(page.getByTestId('status-dev-mode')).toHaveCount(0);
});

test('T-ANIM-3 新建动画、加图层、打关键帧、预览更新、撤销；代码视图与可视化编辑双向一致，代码写错时预览保持上一份', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await page.getByTestId('project-menu').click();
  await page.getByTestId('menu-anim-new').click();
  await page.getByTestId('anim-composition-apply').click();
  await expect(page.getByTestId('anim-timeline')).toBeVisible();
  await expect(page.getByTestId('anim-layer')).toHaveCount(1);
  await ready(page);
  await layoutSettled(page);
  const h0 = await hash(page, 0.8);

  // 加一个色块、给它打关键帧：画面变了
  const id = (await dispatch(page, 'animAddLayer', { type: 'rect' })) as string;
  await expect(page.getByTestId('anim-layer')).toHaveCount(2);
  await dispatch(page, 'animSetKeyframe', { layer: id, prop: 'x', t: 0, v: -600 });
  await dispatch(page, 'animSetKeyframe', { layer: id, prop: 'x', t: 1.5, v: 600, ease: 'cubicOut' });
  await ready(page);
  const h1 = await hash(page, 0.8);
  expect(h1).not.toBe(h0);
  // 同一时刻再取一次结果相同（画面是时间的纯函数）
  expect(await hash(page, 0.8)).toBe(h1);

  // 撤销三步回到起点
  for (let i = 0; i < 3; i++) await dispatch(page, 'undo');
  await ready(page);
  expect(await hash(page, 0.8)).toBe(h0);
  await dispatch(page, 'redo');
  await expect(page.getByTestId('anim-layer')).toHaveCount(2);

  // “动画代码”面板：改时长，可视化这边跟着变（打字的手感在 anim-code.spec.ts）
  await dispatch(page, 'animToggleCode');
  const code = HAS_CODE_EDITOR ? page.getByTestId('anim-code-editor').locator('.cm-content') : page.getByTestId('anim-code-plain');
  await expect(code).toBeVisible();
  const { text } = await animText(page);
  const fill = async (value: string) => {
    if (!HAS_CODE_EDITOR) return code.fill(value);
    await code.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(value);
  };
  const shown = () => (HAS_CODE_EDITOR ? code.innerText() : code.inputValue());
  await fill(text.replace(/"duration": 2,/, '"duration": 3,'));
  await page.waitForFunction(() => window.__allayTest!.transport().duration === 3, undefined, { timeout: 10_000 });
  // 可视化编辑：代码跟着换成新的文档
  await code.blur();
  await dispatch(page, 'animAddLayer', { type: 'text' });
  await expect.poll(async () => (await shown()).includes('"type": "text"')).toBe(true);

  // 写错：列出原因，预览保持
  await ready(page);
  await layoutSettled(page);
  const good = await hash(page, 0.5);
  await fill('{ "kind": "allay-animation", oops }');
  await expect(page.getByTestId('anim-code-issues')).toBeVisible({ timeout: 10_000 });
  expect((await animText(page)).valid).toBe(false);
  await ready(page);
  expect(await hash(page, 0.5)).toBe(good);
});

test('T-ANIM-4 转为模板：模板库里出现一个普通的用户模板，选中它渲染出的画面与动画相同', async () => {
  dir = makeUserDataDir();
  // 预览按原尺寸画：两种模式的面板宽度不同，适应窗口时画布大小不一样，逐像素比不了
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, editor: { zoom: '100' } } }));
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Roundtrip' });
  await ready(page);
  const h = await hash(page, 0.6);
  const ref = (await dispatch(page, 'animConvertToTemplate')) as { id: string; version: string };
  expect(ref.id).toMatch(/^user\.[0-9a-f]{6}\.roundtrip$/);
  const entries = await page.evaluate(() => window.__allayTest!.templates());
  const entry = entries.find((e) => e.id === ref.id);
  expect(entry?.source).toBe('user');
  expect(await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), ref)).toBe(true);
  await ready(page);
  await expect(page.getByTestId('anim-timeline')).toHaveCount(0);
  expect(await hash(page, 0.6)).toBe(h);
});

// ---- 第二轮反馈：界面变形、代码窗口、实时预览（docs/animation-editor.md 6.11）----

test('T-ANIM-9 进入动画编辑器时界面原地变形：预设、模板参数、模板库收起，图层、属性、关键帧时间轴出现；退出时变回去', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await expect(page.getByTestId('left-tab-templates')).toBeVisible();
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-mode', 'template');
  await dispatch(page, 'animNew');
  // 变形的过程中先淡出（透明度变低），换完以后才出现动画的面板
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-mode', 'animation');
  await expect(page.getByTestId('panel-outliner')).toBeVisible();
  await expect(page.getByTestId('workspace-bar')).toBeVisible();
  // 模板库收着，点一下就打开；点一个模板是用它新建工程（docs/06-ui-design.md 6.17）
  // 收起的面板里的东西被裁掉，但仍算“可见”，所以看宽度
  const library = async () => (await page.getByTestId('panel-left').boundingBox())?.width ?? 0;
  await expect(page.getByTestId('toggle-library')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(library).toBeLessThan(2);
  await page.getByTestId('toggle-library').click();
  await expect.poll(library).toBeGreaterThan(200);
  await expect(page.getByTestId('left-tab-templates')).toBeVisible();
  await expect(page.getByTestId('left-tab-presets')).toHaveCount(0);
  await expect(page.getByTestId('right-tab-props')).toHaveCount(0);
  await expect(page.getByTestId('right-tab-output')).toBeVisible();
  // 时间轴长高了（平滑过渡结束后）
  await expect.poll(async () => (await page.getByTestId('timeline-slot').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(279);
  // 选回内置模板：变回去
  expect(await page.evaluate(() => window.__allayTest!.loadBuiltin())).toBe(true);
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-mode', 'template');
  await expect(page.getByTestId('left-tab-templates')).toBeVisible();
  await expect(page.getByTestId('panel-outliner')).toHaveCount(0);
  await expect(page.getByTestId('workspace-bar')).toHaveCount(0);
});

/** 主窗口关掉代码窗口 */
async function closeCodeWindow(app: Launched['app'], page: Page): Promise<void> {
  await page.evaluate(() => window.allay.codeWindow.close());
  await expect.poll(() => app.windows().some((w) => w.url().endsWith('/code.html'))).toBe(false);
}

test('T-ANIM-10 代码窗口：安全设置与主窗口相同、只能调一个通道；与主窗口双向同步，撤销走同一份历史；实时预览标出在生效的代码，点代码跳到时刻', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { app, page } = launched;
  await ready(page);
  await dispatch(page, 'animNew');
  await ready(page);
  // 模块不在：不提供代码窗口（命令不可用、菜单项灰掉），“编辑代码”改开主窗口里的代码面板，照样能改；窗口的安全设置无从检查
  if (!HAS_CODE_EDITOR) {
    const refused = await page.evaluate(() => window.__allayTest!.dispatch('animOpenCodeWindow'));
    expect(refused).toMatchObject({ ok: false, message: expect.stringContaining('not available') as unknown });
    await page.getByRole('button', { name: /^(视图|View)$/ }).click();
    await expect(page.getByTestId('menu-anim-code-window')).toHaveAttribute('data-disabled', '');
    await page.keyboard.press('Escape');
    await dispatch(page, 'animEditCode');
    const plain = page.getByTestId('anim-code-plain');
    await expect(plain).toBeVisible();
    const { text } = await animText(page);
    await plain.fill(text.replace(/"duration": 2,/, '"duration": 3,'));
    await page.waitForFunction(() => window.__allayTest!.transport().duration === 3, undefined, { timeout: 10_000 });
    expect(app.windows().filter((w) => w.url().endsWith('/code.html'))).toHaveLength(0);
    return;
  }
  const codePromise = app.waitForEvent('window', { predicate: (p) => p.url().endsWith('/code.html') });
  await dispatch(page, 'animOpenCodeWindow');
  const code = await codePromise;
  await expect(code.getByTestId('code-window')).toHaveAttribute('data-status', 'synced', { timeout: 15_000 });

  // 1.6：同一份 webPreferences，页面来自 app://，响应带同一份 CSP
  const prefs = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => {
      const p = (w.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> }).getLastWebPreferences();
      return { url: w.webContents.getURL(), contextIsolation: p.contextIsolation, sandbox: p.sandbox, nodeIntegration: p.nodeIntegration, webSecurity: p.webSecurity, webviewTag: p.webviewTag, nodeIntegrationInWorker: p.nodeIntegrationInWorker, nodeIntegrationInSubFrames: p.nodeIntegrationInSubFrames, preload: String(p.preload ?? '') };
    }),
  );
  const codePrefs = prefs.find((p) => p.url.endsWith('/code.html'))!;
  const mainPrefs = prefs.find((p) => p.url.endsWith('/index.html'))!;
  expect(codePrefs.url).toBe('app://renderer/code.html');
  expect(codePrefs).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false });
  expect(codePrefs.preload).toBe(mainPrefs.preload);
  const csp = await code.evaluate(async () => (await fetch('app://renderer/code.html')).headers.get('content-security-policy'));
  expect(csp).toContain("default-src 'none'");
  // 代码窗口调别的通道一律被主进程拒绝
  const denied = await code.evaluate(async () => {
    const out: string[] = [];
    for (const call of [() => window.allay.settings.set({ theme: 'light' }), () => window.allay.templates.list(), () => window.allay.codeWindow.publish({ type: 'time', t: 0, playing: false }), () => window.allay.app.info()]) {
      try {
        await call();
        out.push('resolved');
      } catch (e) {
        out.push(e instanceof Error && /untrusted sender/.test(e.message) ? 'rejected' : `other: ${String(e)}`);
      }
    }
    return out;
  });
  // 只放行 codeWindow:send 一个通道（连 app.info 也不行）
  expect(denied).toEqual(['rejected', 'rejected', 'rejected', 'rejected']);

  // 主窗口 → 代码窗口：加一个色块，代码里立刻有它
  const documentEditor = code.getByRole('textbox', { name: /^(动画代码|Animation code)$/ });
  await expect(code.getByTestId('code-window-tab-doc')).toHaveAttribute('aria-selected', 'true');
  await expect(code.getByTestId('code-window-script')).toBeHidden();
  await dispatch(page, 'animAddLayer', { type: 'rect' });
  await expect(documentEditor).toContainText('"type": "rect"', { timeout: 10_000 });

  // 代码窗口 → 主窗口：改时长
  const { text } = await animText(page);
  await documentEditor.click();
  await code.keyboard.press('Control+a');
  await code.keyboard.insertText(text.replace(/"duration": 2,/, '"duration": 3,'));
  await page.waitForFunction(() => window.__allayTest!.transport().duration === 3, undefined, { timeout: 10_000 });
  // 撤销走主窗口的历史：在代码窗口里按 Ctrl+Z，时长回到 2
  await code.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__allayTest!.transport().duration === 2, undefined, { timeout: 10_000 });
  await expect(documentEditor).toContainText('"duration": 2,', { timeout: 10_000 });

  // 实时预览：播放头在 0.3 s 时标出方块 y 的区间
  await code.getByTestId('code-window-live').click();
  await page.evaluate(() => window.__allayTest!.setTime(0.3));
  await expect(code.getByTestId('code-window-live-label')).toContainText('· y · backOut', { timeout: 10_000 });
  await expect(documentEditor.locator('.cm-live-segment').first()).toBeVisible();
  // 点代码里 1.2 s 的那个关键帧：主窗口跳过去
  await documentEditor.locator('.cm-line', { hasText: '"t": 1.2' }).first().click();
  await page.waitForFunction(() => Math.abs(window.__allayTest!.transport().time - 1.2) < 1e-6, undefined, { timeout: 10_000 });

  await closeCodeWindow(app, page);
});
