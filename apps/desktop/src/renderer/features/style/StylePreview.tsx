import type { ParamValues } from '@allay/template-sdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { loadShader } from '../../engine-host/shaders';
import { openStill, STILL_MAX_FRAMES, type StillSession } from '../../engine-host/still';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import type { TemplateSource } from '../../templates/catalog';

/** 用独立的杂务 Worker 看套用结果，绝不临时改主预览、播放头或撤销历史。连续输入合并，只画最后一份。 */
export function StylePreview({ source, params }: { source: TemplateSource; params: ParamValues }) {
  const { t, i18n } = useTranslation();
  const output = useProjectStore((s) => s.output);
  const shader = useProjectStore((s) => s.shader);
  const stamp = useResourceStore((s) => s.state?.stamp);
  const canvas = useRef<HTMLCanvasElement>(null);
  const worker = useRef<EngineHost | null>(null);
  const queue = useRef(Promise.resolve());
  const [status, setStatus] = useState<'drawing' | 'ready' | 'failed'>('drawing');
  const [position, setPosition] = useState(50);
  const locale = i18n.language;
  const request = useMemo(() => ({ source, params, output, shader, stamp, locale }), [source, params, output, shader, stamp, locale]);
  const loaded = useRef<{ request: typeof request; still: StillSession; used: number } | null>(null);
  useEffect(() => () => {
    worker.current?.dispose();
    worker.current = null;
    loaded.current = null;
  }, [source]);
  useEffect(() => {
    let active = true;
    const reuse = loaded.current?.request === request;
    if (!reuse) setStatus('drawing');
    const timer = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (!active) return;
        if (!worker.current || worker.current.dead) {
          const host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => request.source.assets) });
          if (!active) {
            host.dispose();
            return;
          }
          worker.current = host;
          loaded.current = null;
        }
        // 只改变取帧位置时复用已装载的模板和素材，不为每一个滑块位置重新编译光影。
        if (loaded.current?.request !== request || loaded.current.used >= STILL_MAX_FRAMES) {
          const input = await loadShader(request.shader);
          if (!active) return;
          const still = await openStill(worker.current, {
            source: request.source, params: request.params, ...request.output, locale: request.locale, shader: input, maxEdge: 560,
          });
          if (!active) return;
          loaded.current = { request, still, used: 0 };
        }
        const { still } = loaded.current;
        loaded.current.used++;
        const frame = await still.at(still.duration * position / 100);
        if (!active || !canvas.current) return;
        canvas.current.width = frame.width;
        canvas.current.height = frame.height;
        const context = canvas.current.getContext('2d');
        if (!context) throw new Error('no context');
        context.putImageData(frame, 0, 0);
        setStatus('ready');
      }).catch(() => {
        if (active) {
          loaded.current = null;
          setStatus('failed');
        }
      });
    }, reuse ? 24 : 280);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [request, position]);
  return (
    <div className="shrink-0 space-y-1">
      <div className="relative flex h-40 items-center justify-center rounded-lg bg-well">
        <canvas ref={canvas} className="preview-checker-sm max-h-full max-w-full" hidden={status !== 'ready'} aria-label={t('styleFlow.preview')} data-testid="style-preview" />
        {status !== 'ready' && <span className="text-xs text-fg-muted">{t(status === 'drawing' ? 'styleFlow.drawing' : 'styleFlow.previewFailed')}</span>}
      </div>
      <label className="flex items-center gap-2 text-xs text-fg-subtle">
        {t('styleFlow.preview')}
        <input type="range" className="min-w-0 flex-1 accent-primary" min={0} max={100} value={position} onChange={(e) => setPosition(e.currentTarget.valueAsNumber)} />
        <span className="w-9 text-right num">{position}%</span>
      </label>
    </div>
  );
}
