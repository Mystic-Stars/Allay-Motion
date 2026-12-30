// 用户点事件才渲染。只建一个临时杂务 Worker，关闭、换事件或改参数时立即归还。
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EventInput } from '../../../shared/animation/event-plan';
import { previewEvent } from '../../../shared/animation/event-sequence';
import { DOC_PARAM, type AnimationDoc } from '../../../shared/animation/schema';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { loadShader } from '../../engine-host/shaders';
import { openStill } from '../../engine-host/still';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { eventName } from './commands-events';
import { sourceFromDoc } from './source';

export function EventPreview({ doc, input, at }: { doc: AnimationDoc; input: EventInput; at: number }) {
  const { t, i18n } = useTranslation();
  const output = useProjectStore((s) => s.output);
  const shader = useProjectStore((s) => s.shader);
  const assets = useProjectStore((s) => s.template?.assets ?? null);
  const stamp = useResourceStore((s) => s.state?.stamp);
  const locale = i18n.language;
  const request = useMemo(() => ({ doc, input, output, at, locale, assets, shader, stamp }), [doc, input, output, at, locale, assets, shader, stamp]);
  const [result, setResult] = useState<{ request: typeof request; image: ImageData | null }>();
  useEffect(() => {
    let host: EngineHost | undefined;
    let stopped = false;
    async function render() {
      try {
        const { doc, input, output, at, locale, assets, shader } = request;
        const scene = previewEvent(doc, input, output, locale.startsWith('zh') ? 'zh-CN' : 'en', eventName);
        if (!scene) throw new Error('invalid event');
        const source = { ...sourceFromDoc({ id: 'event.builtin.preview', version: '1.0.0' }, scene), assets };
        const pack = await loadShader(shader);
        if (stopped) return;
        host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => assets) });
        if (stopped) return;
        const still = await openStill(host, { source, params: { [DOC_PARAM]: JSON.stringify(scene) }, ...output, locale, maxEdge: 450, ...(pack && { shader: pack }) });
        if (stopped) return;
        const image = await still.frame(Math.ceil(at * output.fps - 1e-8));
        if (!stopped) setResult({ request, image });
      } catch {
        if (!stopped) setResult({ request, image: null });
      } finally {
        host?.dispose();
        host = undefined;
      }
    }
    const timer = window.setTimeout(() => void render(), 280);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      host?.dispose();
      host = undefined;
    };
  }, [request]);
  const image = result?.request === request ? result.image : undefined;
  return (
    <div className="grid h-36 place-items-center overflow-hidden rounded-lg bg-well" aria-busy={image === undefined} data-testid="event-preview">
      {image ? <canvas width={image.width} height={image.height} className="preview-checker-sm max-h-36 max-w-full object-contain"
        ref={(canvas) => { canvas?.getContext('2d')?.putImageData(image, 0, 0); }} aria-label={t('eventsFlow.preview')} />
        : <span role="status" className="text-xs text-fg-muted">{t(image === null ? 'eventsFlow.previewFailed' : 'eventsFlow.drawing')}</span>}
    </div>
  );
}
