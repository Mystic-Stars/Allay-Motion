import { Button } from '@allay/ui/components/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@allay/ui/components/popover';
import { Switch } from '@allay/ui/components/switch';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { Gauge } from '@phosphor-icons/react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { previewEngine } from '../preview/previewEngine';
import { PROXY_GROUPS, proxyDoc, sceneLoad } from './layerProxy';
import { useStage } from './stageTools';
import { useAnimationUi } from './uiState';

const subscribe = (notify: () => void) => previewEngine.observeFrames(notify);
const lastFrame = () => previewEngine.frameStats;
const restore = () => useStage.setState({ proxy: null });

/** 只让读数随帧更新，统计场景和查结构不跟着播放头重跑。 */
function FrameTiming({ target }: { target: number }) {
  const { t } = useTranslation();
  const frame = useSyncExternalStore(subscribe, lastFrame);
  const fps = usePreviewStore((s) => s.measuredFps);
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-fg-muted" data-testid="perf-timing">
      <span className="num" title={t('perfFlow.budget', { ms: (1000 / target).toFixed(1) })}>
        {frame && t(frame.cached ? 'perfFlow.cached' : 'perfFlow.render', { ms: frame.ms.toFixed(1) })}
      </span>
      <span className="num">{fps === null ? t('perfFlow.target', { target }) : t('perfFlow.fps', { fps: Math.round(fps), target })}</span>
    </div>
  );
}

/** 结构 info 可能要从存档读数据。只在用户点名后依次取，每份资源只读一次，离开就停。 */
function StructureBlocks({ structures }: { structures: ReadonlyMap<string, number> }) {
  const { t, i18n } = useTranslation();
  // 资源和副本数在组件的 key 里。只变了别的图层时，沿用上一次读取，不打断正在进行的统计。
  const [entries] = useState(structures);
  const [requested, setRequested] = useState(false);
  const [result, setResult] = useState<{ blocks: number; missing: number } | null>(null);
  useEffect(() => {
    if (!requested) return;
    let cancelled = false;
    const count = async () => {
      let blocks = 0;
      let missing = 0;
      for (const [id, copies] of entries) {
        const info = await window.allay.structures.info(id).catch(() => null);
        if (cancelled) return;
        if (info) blocks += info.solid * copies;
        else missing++;
      }
      setResult({ blocks, missing });
    };
    void count();
    return () => { cancelled = true; };
  }, [requested, entries]);
  if (!requested) return <Button size="sm" variant="secondary" data-testid="perf-blocks" onClick={() => setRequested(true)}>{t('perfFlow.countBlocks')}</Button>;
  return (
    <p role="status" className="text-xs text-fg-muted" aria-busy={!result} data-testid="perf-blocks-result">
      {result ? t('perfFlow.blocks', { blocks: result.blocks.toLocaleString(i18n.language) }) : t('perfFlow.reading')}
      {result && result.missing > 0 && t('perfFlow.missing', { missing: result.missing })}
    </p>
  );
}

function PerformancePanel({ doc }: { doc: AnimationDoc }) {
  const { t, i18n } = useTranslation();
  const proxy = useStage((s) => s.proxy);
  const ids = useAnimationUi((s) => s.layers);
  const output = useProjectStore((s) => s.output);
  const original = useMemo(() => sceneLoad(doc, output), [doc, output]);
  const current = useMemo(() => proxy ? sceneLoad(proxyDoc(doc, proxy), output) : original, [doc, output, original, proxy]);
  const canFocus = useMemo(() => ids.length > 0 && proxyDoc(doc, { focus: ids }) !== doc, [doc, ids]);
  const focus = proxy && 'focus' in proxy;
  const hidden = proxy && 'hide' in proxy ? proxy.hide : [];
  const number = (n: number) => n.toLocaleString(i18n.language);
  return (
    <div className="flex flex-col gap-2.5">
      <PopoverTitle className="text-base font-semibold">{t('perfFlow.title')}</PopoverTitle>
      <FrameTiming target={output.fps} />
      <div className="flex flex-col gap-1.5 rounded-lg bg-well px-2.5 py-2 text-xs">
        <div className="flex justify-between gap-2">
          <span className="text-fg-muted">{t('perfFlow.layers')}</span>
          <span className="num" data-testid="perf-layers">{number(current.drawings)} / {number(original.drawings)}</span>
        </div>
        {(['copies', 'particles', 'compositions'] as const).map((key) => (
          <div key={key} className="flex justify-between gap-2">
            <span className="text-fg-muted">{t(`perfFlow.${key}`)}</span>
            <span className="num" data-testid={'perf-' + key}>{number(current[key])}{key === 'compositions' && ' / ' + number(current.capacity)}</span>
          </div>
        ))}
        {current.structures.size > 0 && <StructureBlocks key={JSON.stringify([...current.structures])} structures={current.structures} />}
      </div>
      {original.compositions > original.capacity && (
        <p className="text-xs text-warning">{t('perfFlow.capacity', { peak: original.compositions, capacity: original.capacity })}</p>
      )}
      <p className="text-xs text-fg-muted">{t('perfFlow.hint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" disabled={!canFocus} onClick={() => useStage.setState({ proxy: { focus: ids } })} data-testid="perf-focus">
          {t('perfFlow.focus')}
        </Button>
        <Button size="sm" variant="ghost" disabled={!proxy} onClick={restore} data-testid="perf-restore">{t('perfFlow.restore')}</Button>
      </div>
      {focus ? (
        <p className="text-xs text-fg-muted">{t('perfFlow.focusHint')}</p>
      ) : original.groups.size > 0 && (
        <fieldset>
          <legend className="mb-1 text-xs font-medium text-fg-muted">{t('perfFlow.hide')}</legend>
          {PROXY_GROUPS.map((group) => {
            const count = original.groups.get(group);
            if (!count) return null;
            const name = t(`perfFlow.groups.${group}`);
            return (
              <label key={group} className="flex min-h-8 cursor-pointer items-center gap-3">
                <span className="flex-1">{name}</span>
                <span className="num text-xs text-fg-muted">{number(count)}</span>
                <Switch checked={hidden.includes(group)} aria-label={name} data-testid={'perf-hide-' + group} onCheckedChange={(on) => {
                  const hide = on ? [...hidden, group] : hidden.filter((v) => v !== group);
                  useStage.setState({ proxy: hide.length ? { hide } : null });
                }} />
              </label>
            );
          })}
        </fieldset>
      )}
      {proxy && !current.drawings && <p role="status" className="text-xs text-fg-muted">{t('perfFlow.empty')}</p>}
    </div>
  );
}

export function PreviewPerformance() {
  const { t } = useTranslation();
  const proxy = useStage((s) => s.proxy);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={t('perfFlow.title')} title={t('perfFlow.title')} data-testid="stage-performance" className={cn('grid size-6 place-items-center rounded-md text-fg-subtle hover:text-foreground', proxy && 'bg-control-hi text-primary-text')}>
        <Gauge size={ICON.md} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80" data-testid="perf-panel">
        {open && doc && <PerformancePanel doc={doc} />}
      </PopoverContent>
    </Popover>
  );
}

/** 即使收起选框、开始绘制贴图或出现预览错误，也能直接恢复。 */
export function ProxyNotice({ inline }: { inline: boolean }) {
  const { t } = useTranslation();
  const proxy = useStage((s) => s.proxy);
  if (!proxy) return null;
  const isolated = 'focus' in proxy;
  return (
    <div role="status" data-testid="stage-proxy-note" className={cn('absolute left-1/2 z-30 flex max-w-full -translate-x-1/2 items-center gap-2 rounded-lg bg-surface-2 py-1 pr-1 pl-2.5 text-xs shadow-float', inline ? 'bottom-3' : 'bottom-16')}>
      <span className="text-primary-text">{isolated ? t('perfFlow.isolated') : t('perfFlow.active')}</span>
      <Button size="sm" variant="secondary" onClick={restore} data-testid="stage-proxy-restore">{t('perfFlow.restore')}</Button>
    </div>
  );
}
