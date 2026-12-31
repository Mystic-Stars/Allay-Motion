import { Allay, AllayDelivery, type AllayDeliveryProps } from '@allay/mascot';
import { ICON_DEFAULTS } from '@allay/ui/lib/icons';
import { FileZip, IconContext, Package } from '@phosphor-icons/react';
import { Toaster } from '@allay/ui/components/sonner';
import { TooltipProvider } from '@allay/ui/components/tooltip';
import { cn } from '@allay/ui/lib/utils';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CompositionDialog } from '../features/animation/CompositionDialog';
import { ModelToolEditor } from '../features/models/ModelToolEditor';
import { ModelToolDialog } from '../features/models/ModelToolPanel';
import { useModelTool } from '../features/models/modelTool';
import { CoverExportDialog } from '../features/cover/CoverExportDialog';
import { CinematicDialog } from '../features/cover/CinematicDialog';
import { NewCoverDialog } from '../features/cover/NewCoverDialog';
import { CommandPalette } from '../features/commands/CommandPalette';
import { useShortcuts } from '../features/commands/useShortcuts';
import { ExportDialog } from '../features/export/ExportDialog';
import { SavePresetDialog, SaveTemplateDialog } from '../features/params/dialogs';
import { EditorServicesProvider } from '../features/params/editorServices';
import { ConfirmHost } from '../features/project/confirm';
import { SaveHistoryDialog } from '../features/project/SaveHistoryDialog';
import { EditorDraftDialog } from '../features/drafts/EditorDraftDialog';
import { ProjectMediaDialog } from '../features/project/ProjectMediaDialog';
import { ArchiveDialog } from '../features/project/ArchiveDialog';
import { QualityDialog } from '../features/animation/QualityDialog';
import { DialogueDialog } from '../features/animation/speech/DialogueDialog';
import { ChannelStyleDialog } from '../features/style/ChannelStyleDialog';
import { ItemIntroDialog } from '../features/style/ItemIntroDialog';
import { DiscoveryDialog, useShowDiscovery } from '../features/resources/DiscoveryDialog';
import { useDropPacks } from '../features/resources/useDropPacks';
import { SettingsDialog } from '../features/settings/SettingsDialog';
import { StructureEditor } from '../features/structure-editor/StructureEditor';
import { finishWorldImport } from '../features/world-import/store';
import { WorldImportHost } from '../features/world-import/WorldImportDialog';
import { closeStructureEditor } from '../features/structure-editor/store';
import { useUpdateNotifications } from '../features/updates/UpdateToast';
import { Onboarding } from '../features/onboarding/Onboarding';
import { Tour } from '../features/onboarding/Tour';
import { StartPage } from '../features/start/StartPage';
import { closeStartPage } from '../features/start/open';
import { resolveLanguage, systemLocale } from '../i18n';
import { hasUnsavedWork } from '../features/project/unsaved';
import { useProjectStore } from '../stores/projectStore';
import { onboardingVisible, startPageVisible, tourVisible, useUiStore } from '../stores/uiStore';
import { ErrorBoundary } from './ErrorBoundary';
import { StatusBar } from './StatusBar';
import { TopBar } from './TopBar';
import { useThemeSync } from './useThemeSync';
import { Workspace } from './Workspace';

/** 窗口标题：工程名（有未保存的改动时前面加 •）和产品名 */
function useWindowTitle() {
  const { t, i18n } = useTranslation();
  const name = useProjectStore((s) => s.name);
  const dirty = useProjectStore(hasUnsavedWork);
  useEffect(() => {
    document.title = `${dirty ? '• ' : ''}${name ?? t('project.untitled')} — ${t('brand.name')}`;
  }, [name, dirty, t, i18n.language]);
}

const DROP_ALLAY = 88;

const closeDialog = () => useUiStore.getState().openDialog(null);

type Delivery = Pick<AllayDeliveryProps, 'kind' | 'from' | 'to' | 'target' | 'carry'> & { id: number };

/**
 * 放下之后（7.6 D 后半段）：有效的包由悦灵送到归宿（资源包→顶栏的素材按钮，模板包→“我的”标签），无效的 sad 0.6 秒。
 * 只按文件名判断送去哪里（.allaytpl 是模板包，.zip、.jar 和文件夹是资源包，其余无效）；真正的安装和通知仍由 useDropPacks 做。
 */
function useDropDelivery(): [Delivery | null, () => void] {
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  useEffect(() => {
    let id = 0;
    const onDrop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length === 0) return;
      const name = (f: File) => f.name.toLowerCase();
      const template = files.some((f) => name(f).endsWith('.allaytpl'));
      const pack = files.some((f) => /\.(?:zip|jar)$/.test(name(f)) || !name(f).includes('.'));
      // 拖放提示里悦灵的中心：整窗居中的一列（悦灵、间距 12、一行字约 28）
      const from = { x: window.innerWidth / 2, y: window.innerHeight / 2 - 20 };
      if (!template && !pack) {
        setDelivery({ id: ++id, kind: 'reject', from });
        return;
      }
      const target = document.querySelector<HTMLElement>(template ? '[data-testid="gallery-tab-mine"]' : '[data-testid="resources-button"]');
      const r = target?.getBoundingClientRect();
      setDelivery({
        id: ++id,
        kind: 'deliver',
        from,
        to: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null,
        target,
        carry: template ? <Package size={18} weight="fill" className="text-foreground" /> : <FileZip size={18} weight="fill" className="text-foreground" />,
      });
    };
    window.addEventListener('drop', onDrop);
    return () => window.removeEventListener('drop', onDrop);
  }, []);
  return [delivery, () => setDelivery(null)];
}

/** 文件拖进窗口（7.6 D）：界面压暗，可放区域出现虚线框，悦灵在中央 hover，下面一行字“放这里” */
function DropOverlay() {
  const { t } = useTranslation();
  return (
    <div data-testid="drop-overlay" className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-scrim p-3">
      <div className="flex size-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-primary">
        <Allay clip="hover" size={DROP_ALLAY} priority="drop" />
        <span className="text-lg font-semibold text-foreground">{t('resources.dropOverlay')}</span>
      </div>
    </div>
  );
}

export function App() {
  const settings = useUiStore((s) => s.settings);
  const dialog = useUiStore((s) => s.dialog);
  // 首次启动引导（6.10）：新装时自动出现，设置里可以重新运行；开着时主界面不可交互（inert）
  const onboarding = useUiStore(onboardingVisible);
  // 新手引导（6.14）：首次启动引导之后自动出现一次，帮助菜单里可以再看；开着时主界面同样 inert，只靠聚光圈出要讲的区域
  const tour = useUiStore(tourVisible);
  // “新建”页（6.17）：盖住顶栏以下，下面的编辑器不可交互
  const start = useUiStore(startPageVisible);
  // 内嵌的建模组件（docs/model-editor.md 第 6 节）：同样盖住顶栏以下，顶栏也不可交互（它的菜单会被盖住）
  const modeling = useModelTool((s) => s.session !== null);
  const { i18n } = useTranslation();
  useThemeSync(settings);
  useShortcuts();
  useWindowTitle();
  useUpdateNotifications();
  const showDiscovery = useShowDiscovery();
  const dragging = useDropPacks();
  const [delivery, endDelivery] = useDropDelivery();

  // 语言设置变化时切换（“跟随系统”按系统首选语言解析）
  useEffect(() => {
    const lng = resolveLanguage(settings.language, systemLocale());
    if (i18n.language !== lng) {
      void i18n.changeLanguage(lng).then(() => {
        document.documentElement.lang = lng;
      });
    }
  }, [settings.language, i18n]);

  return (
    <IconContext.Provider value={ICON_DEFAULTS}>
    <TooltipProvider delay={400}>
      <EditorServicesProvider>
        <div className="flex h-full flex-col bg-background" inert={onboarding || tour || undefined}>
          <ErrorBoundary scope="topbar">
            <div className="contents" inert={modeling || undefined}>
              <TopBar />
            </div>
          </ErrorBoundary>
          <div className="relative flex min-h-0 flex-1 flex-col">
            {/* isolate：下面的工具条、播放头自己有层级，盖着时不能穿上来 */}
            <div className={cn('flex min-h-0 flex-1 flex-col', (start || modeling) && 'isolate')} inert={start || modeling || undefined}>
              <ErrorBoundary scope="workspace">
                <Workspace />
              </ErrorBoundary>
              <ErrorBoundary scope="statusbar">
                <StatusBar />
              </ErrorBoundary>
            </div>
            {start && (
              <ErrorBoundary scope="startPage" variant="overlay" onClose={closeStartPage}>
                <StartPage />
              </ErrorBoundary>
            )}
            {modeling && <ModelToolEditor />}
          </div>
          {dialog && (
            <ErrorBoundary scope={`dialog.${dialog}`} variant="overlay" onClose={closeDialog} resetKey={dialog}>
              {(dialog === 'newAnimation' || dialog === 'animationCanvas') && <CompositionDialog creating={dialog === 'newAnimation'} onClose={closeDialog} />}
              {dialog === 'coverCinematic' && <CinematicDialog onClose={closeDialog} />}
              {dialog === 'newCover' && <NewCoverDialog onClose={closeDialog} />}
              {dialog === 'coverExport' && <CoverExportDialog onClose={closeDialog} />}
              {dialog === 'export' && <ExportDialog onClose={closeDialog} />}
              {dialog === 'settings' && <SettingsDialog />}
              {dialog === 'palette' && <CommandPalette />}
              {dialog === 'savePreset' && <SavePresetDialog onSaved={() => useUiStore.getState().bumpPresets()} />}
              {dialog === 'saveTemplate' && <SaveTemplateDialog />}
              {dialog === 'modelTool' && <ModelToolDialog onClose={closeDialog} />}
              {dialog === 'saveHistory' && <SaveHistoryDialog onClose={closeDialog} />}
              {dialog === 'projectMedia' && <ProjectMediaDialog />}
              {dialog === 'projectArchive' && <ArchiveDialog />}
              {dialog === 'editorDrafts' && <EditorDraftDialog onClose={closeDialog} />}
              {dialog === 'quality' && <QualityDialog onClose={closeDialog} />}
              {dialog === 'dialogue' && <DialogueDialog onClose={closeDialog} />}
              {dialog === 'channelStyle' && <ChannelStyleDialog onClose={closeDialog} />}
              {dialog === 'itemIntro' && <ItemIntroDialog onClose={closeDialog} />}
            </ErrorBoundary>
          )}
          {showDiscovery && dialog !== 'export' && !onboarding && !tour && (
            <ErrorBoundary scope="dialog.discovery" variant="overlay">
              <DiscoveryDialog />
            </ErrorBoundary>
          )}
          {/* 结构编辑器（docs/structures.md 13.3）：盖在工作区上面的一整页，对话框仍在它上面 */}
          <ErrorBoundary scope="structureEditor" variant="overlay" onClose={closeStructureEditor}>
            <StructureEditor />
          </ErrorBoundary>
          <ErrorBoundary scope="dialog.worldImport" variant="overlay" onClose={() => finishWorldImport(null)}>
            <WorldImportHost />
          </ErrorBoundary>
          <ErrorBoundary scope="dialog.confirm" variant="overlay">
            <ConfirmHost />
          </ErrorBoundary>
          {dragging && <DropOverlay />}
          {delivery && !dragging && <AllayDelivery key={delivery.id} {...delivery} size={DROP_ALLAY} onDone={endDelivery} />}
        </div>
        {onboarding && (
          // 引导出错时显示错误层；关掉它就当跳过了引导（之后可以在设置里重新运行），不会把人困在一个坏掉的整页上
          <ErrorBoundary scope="onboarding" variant="overlay" onClose={() => useUiStore.getState().finishOnboarding()}>
            <Onboarding />
          </ErrorBoundary>
        )}
        {tour && (
          // 新手引导出错时同样当作跳过，不把人困住
          <ErrorBoundary scope="tour" variant="overlay" onClose={() => useUiStore.getState().finishTour()}>
            <Tour />
          </ErrorBoundary>
        )}
        <Toaster />
      </EditorServicesProvider>
    </TooltipProvider>
    </IconContext.Provider>
  );
}
