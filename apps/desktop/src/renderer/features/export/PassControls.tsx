import type { OutputSettings, RenderPassRequest } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { ScrubNumberField } from '@allay/ui/editor';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { openStill } from '../../engine-host/still';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { initialDepth, isPassAllowed, passScopes, splitPassLayers, type PassScope } from './passOptions';
import { nearestFrame } from './selection';

export { passSuffix } from './passOptions';

const kinds = ['depth', 'normal', 'mask', 'fx'] as const;
const scopeKey = (scope: PassScope) => scope.id ?? '@flat';
const available = (scope: PassScope, kind: RenderPassRequest['kind']) => (kind === 'fx' ? scope.effects : scope.objects).length > 0;

interface Props {
  doc: AnimationDoc;
  output: OutputSettings;
  value?: RenderPassRequest;
  onChange(value: RenderPassRequest | undefined): void;
  shaderEnabled?: boolean;
  capacity: number;
  disabled: boolean;
  onSplit?(items: ReturnType<typeof splitPassLayers>): void;
}

/** 只随这一项导出，既不改动画也不影响下一次打开导出时的默认画面。 */
export function PassControls({ doc, output, value, onChange, shaderEnabled, capacity, disabled, onSplit }: Props) {
  const { t } = useTranslation();
  const revision = useProjectStore((s) => s.revision);
  const time = useTransportStore((s) => s.time);
  const scopes = useMemo(() => passScopes(doc), [doc]);
  const scope = scopes.find((s) => s.id === value?.scene);
  const choices = value ? scopes.filter((s) => available(s, value.kind)) : [];
  const valid = isPassAllowed(doc, value, shaderEnabled);
  const select = (kind: RenderPassRequest['kind'], preferred?: PassScope) => {
    const s = preferred && available(preferred, kind) ? preferred : scopes.find((item) => available(item, kind));
    if (!s) return;
    if (kind === 'fx') return onChange({ kind, scene: s.id, layers: s.effects.slice(0, s.id === null ? 1 : undefined).map((l) => l.id) });
    if (s.id === null) return;
    const scene = s.id;
    if (kind === 'depth') onChange({ kind, scene, ...initialDepth(doc, scene, output) });
    if (kind === 'normal') onChange({ kind, scene });
    if (kind === 'mask') onChange({ kind, scene, layers: [s.objects[0]!.id] });
  };
  const label = (s: PassScope) => s.name || t('passesFlow.flat');
  const layers = scope ? value?.kind === 'fx' ? scope.effects : scope.objects : [];
  return (
    <div className="grid shrink-0 grid-cols-[88px_minmax(0,1fr)] items-start gap-x-3 gap-y-2" data-testid="export-pass-options">
      <span className="pt-1.5 text-xs text-fg-muted">{t('passesFlow.title')}</span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Select value={value?.kind ?? 'full'} onValueChange={(kind) => {
          if (kind === 'full') onChange(undefined);
          else for (const candidate of kinds) if (candidate === kind) select(candidate, scope);
        }}>
          <SelectTrigger className="w-full" aria-label={t('passesFlow.title')} data-testid="export-pass">
            <SelectValue>{t(`passesFlow.kinds.${value?.kind ?? 'full'}`)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="full" data-testid="export-pass-full">{t('passesFlow.kinds.full')}</SelectItem>
            {kinds.map((kind) => (
              <SelectItem key={kind} value={kind} disabled={shaderEnabled || !scopes.some((s) => available(s, kind))} data-testid={`export-pass-${kind}`}>
                {t(`passesFlow.kinds.${kind}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {shaderEnabled ? <span className="text-xs text-fg-muted">{t('passesFlow.shader')}</span>
          : !scopes.length && <span className="text-xs text-fg-muted">{t('passesFlow.empty')}</span>}
      </div>
      {value && (
        <>
          <span className="pt-1.5 text-xs text-fg-muted">{t('passesFlow.scene')}</span>
          <Select value={scope ? scopeKey(scope) : ''} onValueChange={(key) => {
            const next = choices.find((s) => scopeKey(s) === key);
            if (next) select(value.kind, next);
          }}>
            <SelectTrigger aria-label={t('passesFlow.scene')} className="w-full" data-testid="export-pass-scene">
              <SelectValue className="truncate">{scope ? label(scope) : t('passesFlow.choose')}</SelectValue>
            </SelectTrigger>
            <SelectContent className="max-w-sm">
              {choices.map((s) => (
                <SelectItem key={scopeKey(s)} value={scopeKey(s)}><span className="truncate">{label(s)}</span><span className="num text-xs text-fg-subtle">{s.id}</span></SelectItem>
              ))}
            </SelectContent>
          </Select>
          {value.kind === 'depth' && (
            <>
              <span className="pt-1.5 text-xs text-fg-muted">{t('passesFlow.range')}</span>
              <div className="grid min-w-0 grid-cols-2 gap-2">
                <ScrubNumberField value={value.near} label={t('passesFlow.near')} lead={t('passesFlow.near')} step={1} min={0} max={value.far - 1}
                  commitOnBlur testId="export-pass-near" onChange={(near) => onChange({ ...value, near })} />
                <ScrubNumberField value={value.far} label={t('passesFlow.far')} lead={t('passesFlow.far')} step={1} min={value.near + 1} max={1000000}
                  commitOnBlur testId="export-pass-far" onChange={(far) => onChange({ ...value, far })} />
              </div>
            </>
          )}
          {'layers' in value && (
            <>
              <span className="pt-1.5 text-xs text-fg-muted">{t('passesFlow.layers')}</span>
              <div className="flex min-w-0 gap-1">
                <Select<string, boolean> key={value.scene ?? '@flat'} multiple={value.scene !== null} value={value.scene === null ? value.layers[0] ?? '' : value.layers}
                  onValueChange={(ids) => { if (ids !== null) onChange({ ...value, layers: Array.isArray(ids) ? ids : [ids] }); }}>
                  <SelectTrigger className="min-w-0 flex-1" aria-label={t('passesFlow.layers')} data-testid="export-pass-layers">
                    <SelectValue className="truncate">{value.layers.length > 1 ? t('passesFlow.count', { n: value.layers.length }) : layers.find((l) => l.id === value.layers[0])?.name ?? t('passesFlow.choose')}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="max-w-sm">
                    {layers.map((l) => (
                      <SelectItem key={l.id} value={l.id} data-testid={`export-pass-layer-${l.id}`}>
                        <span className="truncate">{l.name}</span><span className="num text-xs text-fg-subtle">{l.id}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {value.scene !== null && layers.length > 1 && (
                  <Button variant="secondary" onClick={() => onChange({ ...value, layers: layers.length === value.layers.length ? [layers[0]!.id] : layers.map((l) => l.id) })}>
                    {layers.length === value.layers.length ? t('passesFlow.first') : t('passesFlow.all')}
                  </Button>
                )}
              </div>
            </>
          )}
          <div className="col-span-2 flex min-w-0 flex-col gap-1.5 text-xs text-fg-subtle">
            <span>{t(`passesFlow.help.${value.scene === null ? 'flat' : value.kind}`)} {t('passesFlow.raw')}</span>
            {onSplit && scope && 'layers' in value && value.layers.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button variant="secondary" data-testid="export-pass-split" disabled={disabled || !valid || value.layers.length > capacity}
                  onClick={() => onSplit(splitPassLayers(value, scope))}>
                  {t('passesFlow.split', { n: value.layers.length })}
                </Button>
                {value.layers.length > capacity && <span className="text-warning">{t('passesFlow.capacity', { n: capacity })}</span>}
              </div>
            )}
            {valid ? <PassPreview key={JSON.stringify([revision, time, value, output])} pass={value} time={time} output={output} />
              : <span className="text-danger" role="alert">{t('passesFlow.invalid')}</span>}
          </div>
        </>
      )}
    </div>
  );
}

/** 点一次才建一个杂务 Worker。换通道、换参数、开始导出或离开对话框时销毁，不在调数字时反复装素材。 */
function PassPreview({ pass, time, output }: { pass: RenderPassRequest; time: number; output: OutputSettings }) {
  const { t, i18n } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'blank' | 'failed'>('idle');
  const loading = state === 'loading';
  useEffect(() => {
    if (!loading) return;
    const { template, params } = useProjectStore.getState();
    let stopped = false;
    let host: EngineHost | undefined;
    const preview = async () => {
      if (!template?.animation) throw new Error('missing animation');
      host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => template.assets) });
      if (stopped) return;
      const session = await openStill(host, { ...output, source: template, params, maxEdge: 640, locale: i18n.language });
      if (stopped) return;
      const pixels = await session.frame(nearestFrame(time, session.duration, output.fps), { subframes: 1, shutterAngle: 0, pass });
      if (stopped || !canvas.current) return;
      canvas.current.width = pixels.width;
      canvas.current.height = pixels.height;
      const ctx = canvas.current.getContext('2d');
      if (!ctx) throw new Error('2D canvas unavailable');
      ctx.putImageData(pixels, 0, 0);
      setState(pixels.data.some((v, i) => i % 4 === 3 && v !== 0) ? 'ready' : 'blank');
    };
    void preview().catch(() => { if (!stopped) setState('failed'); }).finally(() => host?.dispose());
    return () => { stopped = true; host?.dispose(); };
  }, [loading, pass, time, i18n.language, output]);
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5" aria-busy={loading} aria-live="polite">
      <Button variant="secondary" disabled={loading} data-testid="export-pass-preview" onClick={() => setState('loading')}>
        {loading ? t('passesFlow.loading') : t('passesFlow.preview')}
      </Button>
      <canvas ref={canvas} data-testid="export-pass-image" className="preview-checker-sm max-h-52 max-w-full self-center rounded-md"
        hidden={state !== 'ready'} aria-label={t('passesFlow.preview')} />
      {state === 'failed' && <span role="alert" className="text-danger">{t('passesFlow.failed')}</span>}
      {state === 'blank' && <span className="text-warning">{t('passesFlow.blank')}</span>}
    </div>
  );
}
