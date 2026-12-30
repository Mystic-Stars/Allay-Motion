// 检查器里三维场景用到的内容（docs/animation-editor.md 第 12 节）：结构、灯光、方块状态。
import { BooleanField, ColorField, EnumField, ScrubNumberField, StructureField } from '@allay/ui/editor';
import { Switch } from '@allay/ui/components/switch';
import { Button } from '@allay/ui/components/button';
import { cn } from '@allay/ui/lib/utils';
import { parseBlockState } from '@allay/assets';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { formatStateProps } from '../../../shared/animation/scene3d';
import { LIGHT_DEFAULTS, LIGHT_KINDS, type Layer } from '../../../shared/animation/schema';
import { readBlockstateJson } from '../../engine-host/structure-client';
import { budgetWarnings, structureIssueText } from '../../engine-host/structure-check';
import { usePreviewStore } from '../../stores/previewStore';
import { useResourceStore } from '../../stores/resourceStore';
import { blockPropSpec, defaultProps, type PropSpec } from '../structure-editor/states';
import type { FieldName } from './AnimPropsPanel';
import { patchLayer, Row } from './InspectorFields';
import { TextureRow } from './TextureRow';

interface Editing {
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
}

export function StructureFields({ resolved: r, field, bind }: { resolved: Extract<ResolvedLayer, { type: 'structure' }> } & Editing) {
  const { t } = useTranslation();
  const status = usePreviewStore((s) => s.status);
  const issue = status.kind === 'ready' && budgetWarnings(status.warnings).find((w) => w.layerId === r.id && w.structure === r.structure);
  return (
    <>
      <Row label={t('anim.layerTypes.structure')} bind={r.structure ? bind('structure', t('anim.layerTypes.structure')) : undefined}>
        <StructureField value={r.structure} onChange={(v) => field('structure', v)} label={t('anim.layerTypes.structure')} testId="anim-layer-structure" />
      </Row>
      {issue && (
        <div className="grid gap-1.5 text-xs leading-snug text-warning" data-testid="anim-structure-budget">
          <p>{structureIssueText({ ...issue, name: r.name, shatter: !!r.shatter })}</p>
          {r.shatter && <Button variant="secondary" size="sm" onClick={() => patchLayer(r.id, { shatter: undefined })}>{t('worldFlow.turnOff')}</Button>}
        </div>
      )}
      <Row label={t('anim.scene3d.blockSize')} bind={bind('size', t('anim.scene3d.blockSize'))}>
        <ScrubNumberField value={r.size} min={1} max={4000} step={1} label={t('anim.scene3d.blockSize')} testId="anim-structure-size" onChange={(v) => field('size', v)} />
      </Row>
      <TextureRow layer={r} />
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.scene3d.structureHint')}</p>
    </>
  );
}

export function LightFields({ layer, resolved: r, field, bind, set }: { layer: Extract<Layer, { type: 'light' }>; resolved: Extract<ResolvedLayer, { type: 'light' }>; set(patch: Record<string, unknown>): void } & Editing) {
  const { t } = useTranslation();
  const number = (name: 'angle' | 'softness' | 'width' | 'height', min: number, max: number, step: number) => (
    <Row label={t(`anim.scene3d.${name}`)} bind={bind(name, t(`anim.scene3d.${name}`))}>
      <ScrubNumberField value={r[name] ?? LIGHT_DEFAULTS[name]} min={min} max={max} step={step} label={t(`anim.scene3d.${name}`)} testId={`anim-light-${name}`} onChange={(v) => field(name, v)} />
    </Row>
  );
  return (
    <>
      <Row label={t('anim.scene3d.kind')}>
        <EnumField value={r.kind} label={t('anim.scene3d.kind')} testId="anim-light-kind" options={LIGHT_KINDS.map((k) => ({ value: k, label: t(`anim.scene3d.kinds.${k}`) }))} onChange={(v) => set({ kind: v, ...(v === 'ambient' ? { castShadow: false } : {}) })} />
      </Row>
      <Row label={t('anim.props.color')} bind={bind('color', t('anim.props.color'))}>
        <ColorField value={r.color} onChange={(v) => field('color', v)} label={t('anim.props.color')} testId="anim-light-color" />
      </Row>
      <Row label={t('anim.scene3d.colorTo')}>
        <div className="flex h-7 items-center gap-2">
          <Switch checked={!!r.colorTo} onCheckedChange={(on) => set({ colorTo: on ? '#FF9A3D' : undefined })} aria-label={t('anim.scene3d.colorTo')} data-testid="anim-light-color-to" />
          {r.colorTo && <ColorField value={r.colorTo} onChange={(v) => set({ colorTo: v })} label={t('anim.scene3d.colorTo')} />}
        </div>
      </Row>
      {(r.kind === 'point' || r.kind === 'spot') && (
        <Row label={t('anim.scene3d.range')} bind={bind('range', t('anim.scene3d.range'))}>
          <ScrubNumberField value={r.range} min={1} max={100000} step={10} label={t('anim.scene3d.range')} testId="anim-light-range" onChange={(v) => field('range', v)} />
        </Row>
      )}
      {r.kind === 'spot' && (
        <>
          {number('angle', 1, 170, 1)}
          {number('softness', 0, 1, 0.05)}
        </>
      )}
      {r.kind === 'area' && (
        <>
          {number('width', 1, 20000, 10)}
          {number('height', 1, 20000, 10)}
        </>
      )}
      {r.kind !== 'ambient' && (
        <>
          <Row label={t('anim.scene3d.castShadow')}>
            <BooleanField value={layer.castShadow} onChange={(v) => set({ castShadow: v })} label={t('anim.scene3d.castShadow')} testId="anim-light-shadow" />
          </Row>
          {layer.castShadow && r.kind === 'directional' && (
            <Row label={t('anim.scene3d.shadowDistance')}>
              <ScrubNumberField value={layer.shadowDistance} min={100} max={100000} step={50} label={t('anim.scene3d.shadowDistance')} testId="anim-light-shadow-distance" onChange={(v) => set({ shadowDistance: v })} />
            </Row>
          )}
        </>
      )}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t(`anim.scene3d.lightHints.${r.kind}`)}</p>
    </>
  );
}

/** 这个方块有哪些状态、各能取什么值（从资源栈的方块状态文件读）；还没读到、读不到时为 null */
function useBlockSpec(block: string): PropSpec | null {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const [spec, setSpec] = useState<{ key: string; spec: PropSpec } | null>(null);
  const key = `${stamp}|${block}`;
  useEffect(() => {
    let alive = true;
    void readBlockstateJson(block).then(
      (json) => {
        const spec = blockPropSpec(block, json);
        // 没读到文件、应用自带的表里也没有：不知道有没有状态，不说“没有”
        if (alive && (json || Object.keys(spec).length > 0)) setSpec({ key, spec });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [block, key]);
  return spec?.key === key ? spec.spec : null;
}

/** 方块状态：写成 facing=north, half=top。空着时提示这个方块自己的状态；写法不对时标红，不提交 */
export function BlockStateRow({ block, state, set }: { block: string; state: Readonly<Record<string, string>> | undefined; set(patch: Record<string, unknown>): void }) {
  const { t } = useTranslation();
  const spec = useBlockSpec(block);
  const example = spec && formatStateProps(defaultProps(spec, block.slice(block.indexOf(':') + 1)));
  const known = spec && Object.entries(spec).map(([k, values]) => `${k}=${values.join(' | ')}`).join('\n');
  const [draft, setDraft] = useState(formatStateProps(state));
  const parsed = draft.trim() === '' ? {} : parseBlockState(`x[${draft}]`)?.props;
  const commit = () => {
    if (parsed && formatStateProps(parsed) !== formatStateProps(state)) set({ state: Object.keys(parsed).length > 0 ? parsed : undefined });
  };
  return (
    <Row label={t('anim.scene3d.state')}>
      <input
        value={draft}
        maxLength={500}
        spellCheck={false}
        placeholder={example === undefined ? undefined : example || t('anim.scene3d.stateNone')}
        aria-label={t('anim.scene3d.state')}
        aria-invalid={!parsed}
        title={!parsed ? t('anim.scene3d.stateInvalid') : known ? t('anim.scene3d.stateKnown', { list: known }) : undefined}
        data-testid="anim-block-state"
        className={cn('h-control w-full min-w-0 rounded-md bg-control px-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring', !parsed && 'text-destructive ring-1 ring-destructive')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          e.stopPropagation();
        }}
      />
    </Row>
  );
}
