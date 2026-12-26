import { runInNewContext } from 'node:vm';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { Splash, type SplashOptions } from '../../apps/desktop/src/main/splash';
import { supporterGreeting } from '../../apps/desktop/src/shared/supporter-greeting';
import type { SupporterState } from '../../apps/desktop/src/shared/supporters';

const native = await vi.hoisted(async () => ({
  // electron 仅安装在桌面工作区，和主进程从同一个目录解析。
  electron: (await import('node:module')).createRequire(new URL('../../apps/desktop/package.json', import.meta.url)).resolve('electron'),
  url: '',
  execute: vi.fn(async (_world: number, _scripts: { code: string }[]) => {}),
}));
vi.mock(native.electron, () => ({
  app: { getPreferredSystemLanguages: () => ['zh-Hans'] },
  BrowserWindow: class {
    webContents = { getURL: () => native.url, executeJavaScriptInIsolatedWorld: native.execute };
    async loadURL(url: string) { native.url = url; }
    isDestroyed() { return false; }
    isVisible() { return false; }
    setMenu() {}
    once() {}
    destroy() {}
  },
}));

const ui = {
  language: 'en', theme: 'light', reducedMotion: 'on', supporterSplash: 'night',
  supporterGreetingEnabled: true, supporterName: ' Lin ', supporterGreeting: '',
} satisfies SplashOptions['ui'];
const grants: SupporterState['grants'] = [
  { grantId: 'c835b746-5f96-45d6-968d-7b5ef6fde58a', roles: ['supporter'], frame: 108 },
  { grantId: '74308598-a0ee-468c-84f2-e1ec82a8fb8e', roles: ['gift'] },
  { grantId: 'f61bb951-783d-483a-99bf-19cb48554f4d', roles: ['supporter'], frame: 27 },
];

function launch(patch: Partial<SplashOptions['ui']> = {}) {
  native.execute.mockClear();
  const splash = new Splash({
    origin: 'app://renderer', ui: { ...ui, ...patch }, mascotDir: '', log: createLogger(null, false), hiddenForTests: true,
  });
  onTestFinished(() => splash.close());
  return splash;
}

describe('T-SUP-16 启动画面个性化', () => {
  it('无有效资格不显示问候或背景，关闭问候不读取自定义文字', async () => {
    const custom = { ...ui, supporterGreeting: 'Hi, {name}' };
    expect(supporterGreeting(custom, [])).toBe('');
    expect(supporterGreeting({ ...custom, supporterGreetingEnabled: false }, grants)).toBe('');
    await launch(custom).personalize([]);
    expect(native.execute).not.toHaveBeenCalled();
  });

  it('自动问候按语言显示，补发后仍取最小帧号，无帧号不加后缀', () => {
    expect(supporterGreeting(ui, grants)).toBe('Welcome back, Lin · #0027');
    expect(supporterGreeting({ ...ui, language: 'zh-CN' }, grants.toReversed())).toBe('欢迎回来，Lin · #0027');
    expect(supporterGreeting({ ...ui, supporterName: ' ' }, grants.slice(1, 2))).toBe('Welcome back, creator');
  });

  it('重复占位符一次替换，昵称中的占位符、美元符号和未知标记原样保留', () => {
    const custom = { ...ui, supporterGreeting: '{name} {frame} {frame} {x}', supporterName: '$&{frame}' };
    expect(supporterGreeting(custom, grants)).toBe('$&{frame} 0027 0027 {x}');
    expect(supporterGreeting({ ...custom, supporterGreeting: '{name} {frame}' }, grants.slice(1, 2))).toBe('$&{frame}');
  });

  it('跟随系统语言，只把问候和背景写到隔离世界，不把输入当代码、HTML 或页面地址', async () => {
    const name = '"; throw Error();//';
    const greeting = '<b>{name}</b> `{frame}`';
    await launch({ language: 'system', supporterName: name, supporterGreeting: greeting }).personalize(grants);
    expect(native.url).toBe('app://renderer/splash/zh-CN-light.html#ps');
    const [world, scripts] = native.execute.mock.calls[0]!;
    expect(world).toBeGreaterThan(999);
    const code = scripts[0]!.code;
    expect(code).not.toContain(grants[0]!.grantId);
    const scenery = { dataset: { splash: 'default' } };
    const message = { textContent: '' };
    runInNewContext(code, { document: { querySelector: (selector: string) => selector === '.greeting' ? message : scenery } });
    expect(message).toEqual({ textContent: '<b>' + name + '</b> `0027`' });
    expect(scenery.dataset.splash).toBe('night');
  });

  it('窗口已关闭或已离开本地启动页时忽略迟到的结果', async () => {
    const splash = launch();
    native.url = 'app://renderer/index.html';
    await splash.personalize(grants);
    expect(native.execute).not.toHaveBeenCalled();
    const next = launch();
    const pending = next.personalize(grants);
    next.close();
    await pending;
    expect(native.execute).not.toHaveBeenCalled();
  });
});
