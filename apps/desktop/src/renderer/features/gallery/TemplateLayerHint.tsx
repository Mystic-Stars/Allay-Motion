// 独立订阅播放头，避免播放时让模板库和数百张卡片逐帧更新。
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { StackPlus } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { isScene } from '../../../shared/animation/scene3d';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { editDuration, useEditDoc, useEditTime } from '../animation/composition';
import { templateStamp } from '../animation/templateLayers';
import { templatePlacement } from '../animation/templatePlacement';
import { useAnimationUi } from '../animation/uiState';
import { coverKey, useCoverStore } from './covers';
import { checkedCover, type LibraryItem } from './library';

export function TemplateLayerHint({ items }: { items: readonly LibraryItem[] }) {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const inside = useAnimationUi((s) => s.inside);
  const group = inside && doc?.layers.find((l) => l.id === inside);
  const invalid = useProjectStore((s) => !!s.template?.animation?.issues.length);
  const fps = useProjectStore((s) => s.output.fps);
  const frames = useUiStore((s) => s.settings.editor.showFrames);
  const time = useEditTime();
  const hover = useCoverStore((s) => s.hover?.key);
  const item = useMemo(() => hover ? items.find(({ entry }) => coverKey(entry.id, entry.version) === hover) : undefined, [hover, items]);
  const length = useCoverStore((s) => item ? item.duration ?? checkedCover(item, s.checks)?.duration : null);
  if (!doc) return null;
  if (invalid || (group && (group.locked || isScene(group)))) {
    return (
      <div className="mx-2.5 flex min-h-6 shrink-0 items-center justify-between gap-1 text-xs text-warning" data-testid="gallery-layer-blocked">
        <span>{t(invalid ? 'layersFlow.fixFirst' : group && group.locked ? 'layersFlow.lockedHere' : 'layersFlow.sceneHere')}</span>
        {!invalid && <Button variant="ghost" size="sm" className="shrink-0 px-1.5 text-fg-muted" data-testid="gallery-layer-root" onClick={() => useAnimationUi.getState().setInside(null)}>{t('layersFlow.exit')}</Button>}
      </div>
    );
  }
  if (item?.entry.manifest.templateLayers?.length) {
    return <p className="mx-2.5 flex h-6 shrink-0 items-center text-xs text-fg-muted" title={t('layersFlow.nested')}>{t('layersFlow.noNesting')}</p>;
  }
  const span = length ? templatePlacement(time, editDuration(doc, inside), length) : null;
  const from = templateStamp(span?.from ?? time, fps, frames);
  const to = span ? templateStamp(span.to, fps, frames) : '';
  const label = span?.shortened ? 'fit' : span?.shifted ? 'end' : span ? 'addHere' : 'atPlayhead';
  return (
    <div className="mx-2.5 flex h-6 shrink-0 items-center gap-1.5 rounded-md bg-well px-2 text-xs text-fg-muted"
      title={t('layersFlow.browse')} data-testid="gallery-layer-target" data-from={span?.from ?? time} data-to={span?.to}>
      <StackPlus size={ICON.sm} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{t(`layersFlow.${label}`)}</span>
      <span className="num shrink-0 text-foreground">{from}{to && `–${to}`}</span>
    </div>
  );
}
