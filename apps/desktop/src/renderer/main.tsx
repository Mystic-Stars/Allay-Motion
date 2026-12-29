import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import './app.css';
import { App } from './app/App';
import { installGlobalErrorLogging } from './app/diagnostics';
import { ErrorBoundary } from './app/ErrorBoundary';
import { waitForWebGL2 } from '@allay/engine/webgl-ready';
import { NoWebGL } from './app/NoWebGL';
import { registerCore } from './app/core';
import { applyThemeToDocument } from './app/useThemeSync';
import { initI18n, resolveLanguage, setSystemLocale } from './i18n';
import { loadInitialTemplate } from './features/templates/actions';
import { startTemplateRecents } from './features/gallery/collections';
import { invalidateShaderCache, onShaderMissing } from './engine-host/shaders';
import { previewEngine } from './features/preview/previewEngine';
import { offerRecovery } from './features/project/offerRecovery';
import { startRecovery } from './features/project/recovery';
import { startEditorDrafts } from './features/drafts/controller';
import { offerEditorDrafts } from './features/drafts/EditorDraftDialog';
import { startShaderPersistence } from './features/shaders/state';
import { installTestHooks } from './test-hooks';
import { previewAudio } from './audio/app-audio';
import { startSoundLibrary } from './audio/sound-library';
import { useResourceStore } from './stores/resourceStore';
import { useProjectStore } from './stores/projectStore';
import { flushEditorSettings, flushShaderSettings, useUiStore } from './stores/uiStore';
import { refreshSupporters } from './stores/supporterStore';

async function bootstrap(): Promise<void> {
  // 未捕获的异常和 Promise 拒绝写进日志（经 console.error，主进程收进 logs/main.log）
  installGlobalErrorLogging();
  const [settings, info, resources, recovery] = await Promise.all([
    window.allay.settings.get(),
    window.allay.app.info(),
    window.allay.resources.layers(),
    window.allay.project.recoveryInfo().catch(() => null),
  ]);
  useUiStore.getState().replace(settings);
  void refreshSupporters();
  // 全局光影设定跨重启保持：在装载初始模板之前放回工程状态（初始模板的 reset 沿用它），之后的改动写回设置
  startShaderPersistence();
  // 模板自己的素材键变化无需重读光影包，资源栈变化则可能切换 MC_VERSION。
  useResourceStore.subscribe((s, prev) => {
    if (s.state?.stamp !== prev.state?.stamp) invalidateShaderCache();
  });
  onShaderMissing(id => {
    const shader = useProjectStore.getState().shader;
    if (shader?.enabled && shader.packId === id) previewEngine.retry();
  });
  window.addEventListener('beforeunload', flushShaderSettings);
  window.addEventListener('beforeunload', flushEditorSettings);
  // 先拿到资源栈（和它的 stamp）再装载模板，免得用空栈白装一次
  useResourceStore.getState().replace(resources);
  window.allay.resources.onChanged((next) => useResourceStore.getState().replace(next));
  // 界面注册表：核心命令、标签页、菜单项（可选模块也经它接入）
  registerCore();
  // 预览播放的声音跟着播放状态走（cue 调度、静音、循环）
  previewAudio.start();
  // 音效选择器的库（资源栈合并后的 sounds.json），资源栈一变就重新取
  startSoundLibrary();
  if (info.testHooks) installTestHooks();
  applyThemeToDocument(settings);

  setSystemLocale(info.systemLocale);
  const language = resolveLanguage(settings.language, info.systemLocale);
  const i18n = await initI18n(language);
  document.documentElement.lang = language;

  // 模板列表与默认模板（内置的旗舰模板）。预览引擎等 projectStore 里有了模板再装载
  // GPU 进程正在重启时会暂时取不到，隔一会儿再试；试完仍没有才显示说明页
  const webgl2 = await waitForWebGL2();
  const initial = webgl2 ? loadInitialTemplate(language).catch((error: unknown) => console.error('[templates] initial load failed', error)) : Promise.resolve();

  // 初始模板装好之后才开始记没保存的改动（装它本身不算）
  void initial.then(startRecovery);
  if (webgl2) void initial.then(startTemplateRecents);
  if (webgl2) void initial.then(startEditorDrafts);

  // 设置可能在别处被改（以后的设置对话框、测试），以主进程推来的为准
  window.allay.settings.onChanged((next) => useUiStore.getState().replace(next));

  // “新建”页（6.17）：有要打开的文件时不出现；有要恢复的工程时先问，不恢复才出现
  const wantStart = webgl2 && info.startPage && !settings.startInEditor;
  if (wantStart && !recovery) useUiStore.setState({ startPage: 'launch' });

  const container = document.getElementById('root');
  if (!container) throw new Error('missing #root');
  createRoot(container).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        {/* 最外层的错误边界：渲染时抛错显示错误页，不再整棵卸载成黑屏 */}
        <ErrorBoundary scope="app" variant="app">
          {webgl2 ? <App /> : <NoWebGL info={info} />}
        </ErrorBoundary>
      </I18nextProvider>
    </StrictMode>,
  );

  // 界面就绪：首屏画出来（两次 rAF 之后）、初始模板装好，再告诉主进程（M8）。
  // 主进程据此开始执行排队的文件关联请求（免得和初始模板互相覆盖），并记下启动时间（T-ARC-7）
  const painted = new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  // 上次没有正常退出时，先问要不要恢复，再开始处理双击打开的文件；没有界面（说明页）时不问，副本留着
  void Promise.all([initial, painted])
    .then(async () => {
      if (!webgl2) return;
      const restored = await offerRecovery();
      if (recovery && wantStart && !restored) useUiStore.setState({ startPage: 'launch' });
    })
    .catch((error: unknown) => console.error('[recovery] offer failed', error))
    .then(() => window.allay.host.ready())
    .catch((error: unknown) => console.error('[startup] ready signal failed', error))
    .then(() => { if (webgl2) void offerEditorDrafts(); });
}

void bootstrap();
