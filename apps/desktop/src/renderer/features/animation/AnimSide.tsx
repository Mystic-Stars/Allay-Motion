import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@allay/ui/components/resizable';
import { useCallback, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { usePanelRef } from 'react-resizable-panels';
import { OUTLINE_SHARE } from '../../../shared/anim-layout';
import { Area } from '../../app/Area';
import { ErrorBoundary } from '../../app/ErrorBoundary';
import { fadeClass, useWorkspaceMode } from '../../app/workspaceMode';
import { useProjectStore } from '../../stores/projectStore';
import { CoverMiniPreview } from '../cover/CoverMiniPreview';
import { AnimPropsPanel } from './AnimPropsPanel';
import { currentAreas, setAreas, useWorkspaceId } from './areas';
import { LayersPanel } from './LayersPanel';

// 动画编辑器的右栏（docs/animation-editor.md 6.24）：上面是大纲，下面是属性，中间的分隔条可以拖，比例按工作区记住。

const percent = (share: number) => `${(share * 100).toFixed(2)}%`;

export function AnimSide() {
  const { t } = useTranslation();
  const outline = usePanelRef();
  const workspace = useWorkspaceId();
  const fade = fadeClass(useWorkspaceMode((s) => s.phase), 1);
  const templateKey = useProjectStore((s) => s.template?.ref.id ?? '');
  const cover = useProjectStore((s) => s.template?.animation?.doc.cover ? s.epoch : null);
  useLayoutEffect(() => outline.current?.resize(percent(currentAreas().outline)), [workspace, outline]);
  const record = useCallback(() => {
    requestAnimationFrame(() => {
      const p = outline.current;
      // 右栏收起时高度照旧，但刚卸下的那一帧读不到
      if (!p) return;
      const share = p.getSize().asPercentage / 100;
      if (share > 0) setAreas({ outline: Math.min(OUTLINE_SHARE.max, Math.max(OUTLINE_SHARE.min, Math.round(share * 1000) / 1000)) });
    });
  }, [outline]);
  return (
    <aside aria-label={t('params.title')} className={`h-full min-w-0 ${cover !== null ? 'flex flex-col gap-gap' : ''} ${fade.className}`} style={fade.style} data-testid="params-panel" data-mode="animation">
      <ResizablePanelGroup id="anim-side" orientation="vertical" className={cover !== null ? 'min-h-0 flex-1' : undefined} onLayoutChanged={record}>
        <ResizablePanel id="outline" panelRef={outline} defaultSize={percent(currentAreas().outline)} minSize={percent(OUTLINE_SHARE.min)} maxSize={percent(OUTLINE_SHARE.max)}>
          <Area id="outliner" className="h-[calc(100%-3px)]">
            <ErrorBoundary scope="anim.outliner" resetKey={templateKey}>
              <LayersPanel />
            </ErrorBoundary>
          </Area>
        </ResizablePanel>
        <ResizableHandle data-testid="handle-outline" aria-label={t('anim.areas.outlineHandle')} />
        <ResizablePanel id="properties">
          <Area id="properties" className="mt-[3px] h-[calc(100%-3px)]">
            <ErrorBoundary scope="anim.properties" resetKey={templateKey}>
              <AnimPropsPanel />
            </ErrorBoundary>
          </Area>
        </ResizablePanel>
      </ResizablePanelGroup>
      {cover !== null && <CoverMiniPreview key={cover} />}
    </aside>
  );
}
