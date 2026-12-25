// 检查器里的动作叠加层（docs/animation-editor.md 6.22.2）：开关、影响哪些部位、叠法、强度，合并或删除。加一层在“动作片段”里。
import { Button } from '@allay/ui/components/button';
import { Switch } from '@allay/ui/components/switch';
import { cn } from '@allay/ui/lib/utils';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { overlayParts, overlayProp } from '../../../shared/animation/overlays';
import type { OVERLAY_PROPS } from '../../../shared/animation/roles';
import { MAX_ANIMATION_DURATION, type Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { Group, jointName, Row } from './InspectorFields';

type Role = Extract<Layer, { type: 'player' | 'entity' }>;
type Overlay = NonNullable<Role['overlays']>[number];

export function OverlayFields({ layer, track }: { layer: Role; track(prop: (typeof OVERLAY_PROPS)[number]): ReactNode }) {
  const { t } = useTranslation();
  return (
    <Group id="overlays" title={t('anim.overlays.title')}>
      {/* 后加的叠在上面，列在前面 */}
      {[...(layer.overlays ?? [])].reverse().map((o) => <OverlayRow key={o.slot} layer={layer} overlay={o} strength={track(overlayProp(o.slot))} />)}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.overlays.hint')}</p>
    </Group>
  );
}

function OverlayRow({ layer, overlay: o, strength }: { layer: Role; overlay: Overlay; strength: ReactNode }) {
  const { t } = useTranslation();
  const heading = useId();
  const all = overlayParts(o);
  const parts = o.parts ?? all;
  const set = (patch: Record<string, unknown>) => trigger('animSetOverlay', { layer: layer.id, slot: o.slot, ...patch });
  const act = (id: string) => trigger(id, { layer: layer.id, slot: o.slot });
  return (
    <section aria-labelledby={heading} className="mb-2 border-b border-border pb-2" data-testid={`anim-overlay-${o.slot}`}>
      <div className="flex min-h-row items-center gap-2">
        <h4 id={heading} className="min-w-0 flex-1 truncate text-sm font-medium" title={o.name}>{o.name}</h4>
        <Switch checked={!o.off} onCheckedChange={(on) => set({ off: !on })} aria-label={`${o.name} · ${t('anim.overlays.on')}`} data-testid="anim-overlay-on" />
      </div>
      <div className={cn(o.off && 'opacity-50')}>
        <Row label={t('anim.overlays.parts')}>
          <div className="flex flex-wrap gap-1" role="group" aria-label={t('anim.overlays.parts')}>
            {all.map((part) => {
              const on = parts.includes(part);
              return (
                <button key={part} type="button" aria-pressed={on} disabled={on && parts.length === 1} data-testid={`anim-overlay-part-${part}`}
                  className={cn('h-6 rounded-sm px-1.5 text-xs', on ? 'bg-control-hi text-foreground' : 'bg-control text-fg-subtle hover:text-foreground')}
                  onClick={() => set({ parts: on ? parts.filter((p) => p !== part) : [...parts, part] })}>{t(`anim.role.${jointName(layer, part)}`)}</button>
              );
            })}
          </div>
        </Row>
        <Row label={t('anim.overlays.mode')}>
          <EnumField value={o.mode} label={t('anim.overlays.mode')} testId="anim-overlay-mode" options={(['replace', 'add'] as const).map((value) => ({ value, label: t(`anim.overlays.modes.${value}`) }))} onChange={(mode) => set({ mode })} />
        </Row>
        <Row label={t('anim.overlays.at')}>
          <ScrubNumberField value={o.at} min={0} max={MAX_ANIMATION_DURATION} step={0.05} unit={t('anim.quick.secondsUnit')} label={t('anim.overlays.at')} testId="anim-overlay-at" onChange={(at) => set({ at })} />
        </Row>
        {strength}
      </div>
      <div className="grid grid-cols-2 gap-[5px] pt-1">
        <Button size="sm" variant="secondary" disabled={o.off === true} title={t('anim.overlays.mergeHint')} data-testid="anim-overlay-merge" onClick={() => act('animMergeOverlay')}>{t('anim.overlays.merge')}</Button>
        <Button size="sm" variant="ghost" className="text-danger" data-testid="anim-overlay-remove" onClick={() => act('animRemoveOverlay')}>{t('anim.overlays.remove')}</Button>
      </div>
    </section>
  );
}
