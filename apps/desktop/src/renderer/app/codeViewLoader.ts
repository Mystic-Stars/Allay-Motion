// 只为拿一个代码编辑器而加载可选模块：代码窗口和主窗口的“动画代码”面板用，和开发模式无关（docs/animation-editor.md 6.11）。
// 交给模块的宿主只有代码视图和文案可用：写模板用的面板、命令、文件读写都不给，那些仍要开发模式。
import type { CodeViewProvider, Disposable, EditorHost } from '@allay/host-api';
import i18next from 'i18next';
import { discoveredModules } from './optionalModules';

const none: Disposable = { dispose: () => undefined };
const unsupported = (what: string) => () => Promise.reject(new Error(`${what} is not available to a code view`));

/** 只有代码视图和文案可用的宿主；其余成员一律不可用 */
function codeViewHost(onProvider: (p: CodeViewProvider) => void): EditorHost {
  return {
    templates: { read: unsupported('templates.read'), write: unsupported('templates.write'), current: () => null, onCurrentChange: () => none, onExternalChange: () => none },
    engine: { onDiagnostics: () => none, requestReload: unsupported('engine.requestReload'), lint: () => Promise.resolve([]) },
    commands: { dispatch: unsupported('commands.dispatch') },
    playhead: { get: () => 0, subscribe: () => none },
    domain: { blockIds: () => [], easings: () => [], sdkApi: () => ({ formatVersion: 1, source: '', ctx: [], types: {}, aliases: {}, easings: [] }) },
    ui: {
      registerPanel: () => none,
      registerCommand: () => none,
      registerMessages: (locale, m) => {
        const tree: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(m)) {
          const parts = k.split('.');
          let node = tree;
          for (const part of parts.slice(0, -1)) node = (node[part] ??= {}) as Record<string, unknown>;
          node[parts.at(-1)!] = String(v).slice(0, 2000);
        }
        i18next.addResourceBundle(locale, 'translation', tree, true, false);
        return none;
      },
      registerCodeView: (p) => {
        onProvider(p);
        return none;
      },
      t: (k) => i18next.t(k),
      onLocaleChange: () => none,
    },
  };
}

/** 加载发现了的模块（设置里单独关掉的不算），拿到第一个代码视图的提供者；没有时为 null（模块被拆掉了） */
export async function loadCodeView(switches: Readonly<Record<string, boolean>> = {}): Promise<CodeViewProvider | null> {
  let provider: CodeViewProvider | null = null;
  for (const [id, load] of Object.entries(discoveredModules())) {
    if (switches[id] === false) continue;
    try {
      const mod = await load();
      const activate = mod.activate ?? mod.default?.activate;
      if (typeof activate !== 'function') continue;
      const handle = activate(codeViewHost((p) => (provider ??= p)));
      if (provider) return provider;
      handle?.dispose();
    } catch (error) {
      console.warn('[code-view] module failed to activate', error);
    }
  }
  return provider;
}
