// 检查器里三维场景用到的内容（docs/animation-editor.md 第 12 节）：结构、灯光、方块状态。
import { BooleanField, ColorField, EnumField, ScrubNumberField, StructureField } from '@allay/ui/editor';
import { Switch } from '@allay/ui/components/switch';
import { cn } from '@allay/ui/lib/utils';
import { parseBlockState } from '@allay/assets';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { formatStateProps } from '../../../shared/animation/scene3d';
import { LIGHT_KINDS, type Layer } from '../../../shared/animation/schema';
import type { FieldName } from './AnimPropsPanel';
import { Row } from './InspectorFields';

interface Editing {
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
}

export function StructureFields({ resolved: r, field, bind }: { resolved: Extract<ResolvedLayer, { type: 'structure' }> } & Editing) {
  const { t } = useTranslation();
  return (
    <>
      <Row label={t('anim.layerTypes.structure')} bind={r.structure ? bind('structure', t('anim.layerTypes.structure')) : undefined}>
        <StructureField value={r.structure} onChange={(v) => field('structure', v)} label={t('anim.layerTypes.structure')} testId="anim-layer-structure" />
      </Row>
      <Row label={t('anim.scene3d.blockSize')} bind={bind('size', t('anim.scene3d.blockSize'))}>
        <ScrubNumberField value={r.size} min={1} max={4000} step={1} label={t('anim.scene3d.blockSize')} testId="anim-structure-size" onChange={(v) => field('size', v)} />
      </Row>
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.scene3d.structureHint')}</p>
    </>
  );
}

export function LightFields({ layer, resolved: r, field, bind, set }: { layer: Extract<Layer, { type: 'light' }>; resolved: Extract<ResolvedLayer, { type: 'light' }>; set(patch: Record<string, unknown>): void } & Editing) {
  const { t } = useTranslation();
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
      {r.kind === 'point' && (
        <Row label={t('anim.scene3d.range')} bind={bind('range', t('anim.scene3d.range'))}>
          <ScrubNumberField value={r.range} min={1} max={100000} step={10} label={t('anim.scene3d.range')} testId="anim-light-range" onChange={(v) => field('range', v)} />
        </Row>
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

/** 方块状态：写成 facing=north, half=top。写法不对时标红，不提交 */
export function BlockStateRow({ state, set }: { state: Readonly<Record<string, string>> | undefined; set(patch: Record<string, unknown>): void }) {
  const { t } = useTranslation();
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
        placeholder="facing=north"
        aria-label={t('anim.scene3d.state')}
        aria-invalid={!parsed}
        title={parsed ? undefined : t('anim.scene3d.stateInvalid')}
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
