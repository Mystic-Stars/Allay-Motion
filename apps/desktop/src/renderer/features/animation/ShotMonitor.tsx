import { Button } from '@allay/ui/components/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { ArrowsOutCardinal, MagnifyingGlassMinus, MagnifyingGlassPlus, X } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { MAIN_CAMERA, type ShotBoard } from '../../../shared/animation/schema';
import { cameraName, shotIndex } from '../../../shared/animation/shots';
import { docDuration } from '../../../shared/animation/resolve';
import { scriptCodeOf, ScriptProblem, useScriptTrust } from '../../engine-host/anim-script';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver, loadStamp, onModelsChanged } from '../../engine-host/resource-client';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { formatTimecode } from '../transport/TransportBar';
import { trackPointer } from './pointer';
import { monitorScene, MonitorStream, selectMonitor, useShotMonitor, type MonitorFrame, type MonitorInput, type MonitorTarget } from './shotMonitorState';
import { useStage } from './stageTools';
import { watchTemplateLayers } from './templateLayers';

/** 画布只能移交一次，重试或重新打开时给新的 Worker 一块新画布。 */
function MonitorPicture({ input, retry }: { input: MonitorInput; retry(): void }) {
  const { t } = useTranslation();
  const mount = useRef<HTMLDivElement>(null);
  const stream = useRef<MonitorStream | null>(null);
  const [frame, setFrame] = useState<MonitorFrame>();
  const [fault, setFault] = useState<Error>();
  const assets = input.source.assets;
  useLayoutEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.className = 'block size-full object-contain';
    canvas.dataset.testid = 'shot-monitor-canvas';
    mount.current!.replaceChildren(canvas);
    const current: MonitorStream = new MonitorStream(() => EngineHost.create({
      mode: 'preview', canvas, resolveResource: createResolver(() => assets), strictDeterminism: import.meta.env.DEV,
      onDead: (error) => current.fail(error),
    }), setFrame, (reason) => setFault(reason instanceof Error ? reason : new Error()));
    stream.current = current;
    const stop = useTransportStore.subscribe((state, previous) => {
      if (state.time !== previous.time) current.seek(state.time);
    });
    return () => {
      stop();
      current.dispose();
      stream.current = null;
      canvas.remove();
    };
  }, [assets]);

  useLayoutEffect(() => {
    stream.current?.request(input, useTransportStore.getState().time);
  }, [input]);

  // 切机位后，不能把上一台机位的尾帧当作新画面显示。
  const shown = !fault && frame?.target === input.target ? frame : undefined;
  const doc = input.source.animation?.doc;
  const follow = useMemo(() => input.target.camera === null ? monitorScene(doc, input.target)?.shots : undefined, [doc, input.target]);
  const shot = shown && doc && follow ? follow.cuts[shotIndex(follow, shown.time, docDuration(doc))] : undefined;
  return <>
    <div ref={mount} role="img" aria-label={t('shotsFlow.monitor.picture')} aria-busy={!shown && !fault}
      className={cn('absolute inset-0', !shown && 'invisible')} data-testid="shot-monitor-picture" data-time={shown?.time} />
    {shown ? <>
      <span className="absolute right-1 bottom-1 left-1 flex items-center gap-1 text-2xs text-fg-muted">
        <span className="num rounded bg-surface-2/90 px-1.5">{formatTimecode(shown.time, input.output.fps)}</span>
        {follow && shot && <span className="truncate rounded bg-surface-2/90 px-1.5" data-testid="shot-monitor-live-camera">{cameraName(follow, shot.camera)}</span>}
      </span>
      {shown.shaderIssue && <span className="absolute top-1 left-1 rounded bg-surface-2 px-1.5 text-xs text-warning">{t('shotsFlow.monitor.shader')}</span>}
    </> : <div role="status" className="absolute inset-0 grid place-content-center gap-1 bg-well p-1 text-center text-xs text-fg-muted">
      <span>{fault ? fault instanceof ScriptProblem ? fault.text : t('shotsFlow.monitor.failed') : t('shotsFlow.monitor.loading')}</span>
      {fault && <Button variant="secondary" size="sm" className="justify-self-center" onClick={retry}>{t('shotsFlow.retry')}</Button>}
    </div>}
  </>;
}

function LiveCamera({ target }: { target: MonitorTarget }) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const source = useProjectStore((s) => s.template)!;
  const params = useProjectStore((s) => s.params);
  const output = useProjectStore((s) => s.output);
  const shader = useProjectStore((s) => s.shader);
  const structure = useProjectStore((s) => s.structureRevision);
  const proxy = useStage((s) => s.proxy);
  const hq = useUiStore((s) => s.settings.editor.hqPreview);
  const script = scriptCodeOf(source);
  const trusted = useScriptTrust((s) => !script || s.trusted.has(script));
  const [generation, retry] = useReducer((n: number) => n + 1, 0);
  useResourceStore((s) => s.state?.stamp);
  const stamp = loadStamp(source.assets);
  useEffect(() => onModelsChanged(retry), []);
  useEffect(() => watchTemplateLayers(() => retry()), []);
  useEffect(() => window.allay.videos?.onChanged(() => retry()), []);
  const input = useMemo(() => ({ target, source, params, output, shader, structure, proxy, hq, locale, stamp }),
    [target, source, params, output, shader, structure, proxy, hq, locale, stamp]);
  if (!trusted) return <p role="status" className="absolute inset-0 grid place-items-center bg-well p-2 text-xs text-fg-muted">{t('anim.script.renderWaiting')}</p>;
  return <MonitorPicture key={generation} input={input} retry={retry} />;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const home = { x: 1, y: 1 };

/** 局部浮窗。位置按可移动距离存为比例，拖动分栏、切换画幅后窗口仍在预览区内。 */
function MonitorWindow({ target, board, inline }: { target: MonitorTarget; board: ShotBoard; inline: boolean }) {
  const { t } = useTranslation();
  const output = useProjectStore((s) => s.output);
  const background = useUiStore((s) => s.settings.editor.background);
  const color = useUiStore((s) => s.settings.editor.solidColor);
  const [expanded, setExpanded] = useState(false);
  const [position, setPosition] = useState(home);
  const card = useRef<HTMLElement>(null);
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);
  const start = (e: PointerEvent) => {
    if (e.button !== 0 || !card.current?.parentElement) return;
    const area = card.current.parentElement.getBoundingClientRect();
    const rect = card.current.getBoundingClientRect();
    const dx = Math.max(1, area.width - rect.width);
    const dy = Math.max(1, area.height - rect.height);
    stopDrag.current?.();
    stopDrag.current = trackPointer(e, {
      move: (ev) => setPosition({ x: clamp(position.x + (ev.clientX - e.clientX) / dx), y: clamp(position.y + (ev.clientY - e.clientY) / dy) }),
      up: () => { stopDrag.current = null; },
    }, { live: true });
  };
  const label = target.camera === null ? t('shotsFlow.follow') : cameraName(board, target.camera);
  const zoom = t(expanded ? 'shotsFlow.monitor.reduce' : 'shotsFlow.monitor.enlarge');
  return <div className={cn('pointer-events-none absolute top-12 right-2 left-12 z-30', inline ? 'bottom-2' : 'bottom-14')}>
    <aside ref={card} aria-label={t('shotsFlow.monitor.title')} data-testid="shot-monitor" data-camera={target.camera ?? '_'}
      className="pointer-events-auto absolute flex max-h-full flex-col overflow-hidden rounded-xl bg-surface-2 shadow-float ring-1 ring-border"
      style={{ left: `${position.x * 100}%`, top: `${position.y * 100}%`, transform: `translate(${-position.x * 100}%, ${-position.y * 100}%)`,
        width: expanded ? 'min(100%, 420px)' : 'min(100%, clamp(208px, 32cqw, 280px))' }}>
      <div className="flex shrink-0 items-center gap-0.5 p-1">
        <Button variant="ghost" size="icon-xs" className="shrink-0 touch-none cursor-grab active:cursor-grabbing"
          aria-label={t('shotsFlow.monitor.move')} title={t('shotsFlow.monitor.move')} data-testid="shot-monitor-drag"
          onPointerDown={start} onDoubleClick={() => setPosition(home)} onKeyDown={(e) => {
            const step = e.shiftKey ? 0.25 : 0.05;
            const x = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
            const y = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
            if (!x && !y && e.key !== 'Home') return;
            e.preventDefault();
            e.stopPropagation();
            setPosition(e.key === 'Home' ? home : { x: clamp(position.x + x), y: clamp(position.y + y) });
          }}><ArrowsOutCardinal size={ICON.sm} /></Button>
        <Select value={target.camera ?? '_'} onValueChange={(v) => {
          if (typeof v === 'string') selectMonitor({ scene: target.scene, camera: v === '_' ? null : v });
        }}>
          <SelectTrigger className="min-w-0 flex-1" data-testid="shot-monitor-camera" aria-label={t('shotsFlow.monitor.camera')}>
            <SelectValue><span className="truncate" title={label}>{label}</span></SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="_">{t('shotsFlow.follow')}</SelectItem>
            <SelectItem value={MAIN_CAMERA}>{board.main}</SelectItem>
            {board.cameras.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button size="icon-xs" variant="ghost" aria-label={zoom} title={zoom} data-testid="shot-monitor-zoom" onClick={() => setExpanded(!expanded)}>
          {expanded ? <MagnifyingGlassMinus size={ICON.sm} /> : <MagnifyingGlassPlus size={ICON.sm} />}
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label={t('shotsFlow.monitor.close')} title={t('shotsFlow.monitor.close')} data-testid="shot-monitor-close" onClick={() => selectMonitor(null)}>
          <X size={ICON.sm} />
        </Button>
      </div>
      <div className={cn('relative min-h-0 w-full overflow-hidden', background !== 'solid' && 'preview-checker-sm')}
        style={{ aspectRatio: output.width / output.height, maxHeight: expanded ? 360 : 220, ...(background === 'solid' && { backgroundColor: color }) }}>
        <LiveCamera target={target} />
      </div>
    </aside>
  </div>;
}

/** 默认不创建第二个 Worker。导出期间释放它，回到编辑区时恢复选择。 */
export function ShotMonitor({ inline }: { inline: boolean }) {
  const target = useShotMonitor((s) => s.target);
  const board = useProjectStore((s) => target ? monitorScene(s.template?.animation?.doc, target)?.shots : undefined);
  const busy = useUiStore((s) => s.exporting || s.dialog === 'export');
  return target && board && !busy ? <MonitorWindow target={target} board={board} inline={inline} /> : null;
}
