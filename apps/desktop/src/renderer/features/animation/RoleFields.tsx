import { Button } from '@allay/ui/components/button';
import { BooleanField, EnumField, ItemPicker, ScrubNumberField } from '@allay/ui/editor';
import { cn } from '@allay/ui/lib/utils';
import { CaretDown, Plus, X } from '@phosphor-icons/react';
import { Fragment, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ACTIONS, ARMOR, AXES, BEND_OF, CREATURES, GRIP_PARTS, isHumanoid, isResting, JOINTS, ROLES, WOOL_COLORS, type ROLE_PROPS } from '../../../shared/animation/roles';
import { trigger } from '../../app/registry';
import { LimbFields } from './LimbFields';
import { TextureRow } from './TextureRow';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { Group, jointName, patchLayer, Row } from './InspectorFields';

type Role = Extract<ResolvedLayer, { type: 'player' | 'entity' }>;
type Creature = Extract<Role, { type: 'entity' }>;

export function CreatureFields({ layer }: { layer: Creature }) {
  const { t } = useTranslation();
  const variants = ROLES[layer.entity].variants;
  const set = (fields: Record<string, unknown>) => patchLayer(layer.id, fields);
  return (
    <>
      <Row label={t('anim.layerTypes.entity')}>
        <EnumField value={layer.entity} label={t('anim.layerTypes.entity')} testId="anim-entity-id"
          options={CREATURES.map((value) => ({ value, label: t(`anim.role.${value.slice(10)}`) }))}
          // 不兼容的装备、变种和控制量由命令层统一清理（retargetCreature），这里只传种类
          onChange={(entity) => entity !== layer.entity && set({ entity })} />
      </Row>
      {variants.length > 1 && <Row label={t('anim.props.variant')}>
        <EnumField label={t('anim.props.variant')} testId="anim-entity-variant" value={layer.variant ?? variants[0]!}
          options={variants.map((value) => ({ value, label: t(`anim.role.${value}`) }))} onChange={(variant) => set({ variant })} />
      </Row>}
      <Row label={t('anim.props.baby')}>
        <BooleanField value={layer.baby} label={t('anim.props.baby')} testId="anim-entity-baby" onChange={(baby) => set({ baby })} />
      </Row>
      {layer.entity === 'minecraft:sheep' && <Row label={t('anim.role.wool')}>
        <WoolField value={layer.color ?? WOOL_COLORS[0]!.hex} onChange={(color) => set({ color })} />
      </Row>}
      {layer.entity === 'minecraft:pig' && !layer.baby && <Row label={t('anim.role.saddle')}>
        <BooleanField value={!!layer.controls?.saddle} label={t('anim.role.saddle')} testId="anim-role-saddle" onChange={(saddle) => set({ controls: { saddle } })} />
      </Row>}
      {isHumanoid(layer.entity) && <Row label={t('anim.role.aggressive')}>
        <BooleanField value={!!layer.controls?.aggressive} label={t('anim.role.aggressive')} testId="anim-role-aggressive" onChange={(aggressive) => set({ controls: { aggressive } })} />
      </Row>}
      {layer.entity === 'minecraft:fox' && <Row label={t('anim.role.pose')}>
        <EnumField value={String(layer.controls?.pose ?? 0)} label={t('anim.role.pose')} testId="anim-fox-pose"
          options={['stand', 'sit', 'sleep', 'crouch'].map((key, i) => ({ value: String(i), label: t(`anim.role.${key}`) }))}
          onChange={(value) => set({ controls: { pose: Number(value) } })} />
      </Row>}
    </>
  );
}

export function PoseFields({ layer, inScene, track }: { layer: Role; inScene: boolean; track(prop: typeof ROLE_PROPS[number]): ReactNode }) {
  const { t } = useTranslation();
  const [joint, select] = useState<typeof JOINTS[number]>('head');
  const resting = layer.type === 'entity' && isResting(layer);
  const hint = useId();
  const bend = layer.type === 'player' || isHumanoid(layer.entity) ? BEND_OF[joint] : undefined;
  const set = (fields: Record<string, unknown>) => patchLayer(layer.id, fields);
  return (
    <Group id="pose" title={t('anim.role.motion')}>
      {/* 坐下、睡觉时动作和速度不起作用：仍显示当前值，但禁用并说明原因 */}
      <div inert={resting} aria-disabled={resting || undefined} aria-describedby={resting ? hint : undefined} data-testid="anim-role-gait" className={cn('flex flex-col', resting && 'opacity-50')}>
        <Row label={t('anim.role.action')} lead={<KeySpacer />}>
          <EnumField value={layer.action} label={t('anim.role.action')} testId="anim-role-action" options={ACTIONS.map((value) => ({ value, label: t(`anim.role.${value}`) }))} onChange={(action) => set({ action })} />
        </Row>
        {layer.action !== 'still' && <Row label={t('anim.role.speed')} lead={<KeySpacer />}>
          <ScrubNumberField value={layer.speed} min={0} max={4} step={0.05} unit="×" label={t('anim.role.speed')} testId="anim-role-speed" onChange={(speed) => set({ speed })} />
        </Row>}
      </div>
      {resting
        ? <div className="grid grid-cols-[minmax(72px,30%)_1fr] gap-2.5 py-1.5"><p id={hint} className="col-start-2 text-xs leading-relaxed text-fg-muted" data-testid="anim-role-resting">{t('anim.role.resting')}</p></div>
        : (layer.action === 'walk' || layer.action === 'run') && track('stride')}
      {layer.type === 'player' && <Row label={t('anim.role.crouch')} lead={<KeySpacer />}>
        <BooleanField value={layer.crouch} label={t('anim.role.crouch')} testId="anim-role-crouch" onChange={(crouch) => set({ crouch })} />
      </Row>}
      {inScene && <Row label={t('anim.role.ground')} lead={<KeySpacer />}>
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" className="min-w-0 flex-1" title={t('anim.role.groundHint')} data-testid="anim-role-ground" onClick={() => trigger('animGroundLayer', { layer: layer.id })}>{t('anim.role.groundNow')}</Button>
          <Button size="sm" variant="secondary" className="min-w-0 flex-1" title={t('anim.role.groundPathHint')} data-testid="anim-role-ground-path" onClick={() => trigger('animGroundLayer', { layer: layer.id, path: true })}>{t('anim.role.groundPath')}</Button>
        </div>
      </Row>}
      <Row label={t('anim.role.joint')} lead={<KeySpacer />}>
        <EnumField value={joint} label={t('anim.role.joint')} testId="anim-role-joint" onChange={(v) => select(v as typeof joint)}
          options={JOINTS.map((value) => ({ value, label: t(`anim.role.${jointName(layer, value)}`) }))} />
      </Row>
      {AXES.map((axis) => track(`${joint}${axis}`))}
      {bend && track(bend)}
      {bend && <LimbFields layer={layer} joint={joint} lead={<KeySpacer />} track={track} />}
    </Group>
  );
}

export function GearFields({ layer, track }: { layer: Role; track(prop: typeof ROLE_PROPS[number]): ReactNode }) {
  const { t } = useTranslation();
  const [tuning, tune] = useState<Partial<Record<'mainHand' | 'offHand', boolean>>>({});
  const fox = layer.type === 'entity' && layer.entity === 'minecraft:fox';
  if (layer.type === 'entity' && !fox && !isHumanoid(layer.entity)) return null;
  const armor = layer.armor ?? {};
  const chest = typeof armor.chest === 'object' ? armor.chest.material : armor.chest;
  return (
    <Group id="gear" title={t('anim.role.gear')}>
      {(['mainHand', 'offHand'] as const).map((hand) => {
        if (fox && hand === 'offHand') return null;
        const item = layer.items?.[hand];
        const label = t(`anim.role.${fox ? 'mouth' : hand}`);
        const id = `anim-role-${hand}`;
        const change = (value?: string) => {
          const items = { ...layer.items };
          if (value) items[hand] = value;
          else delete items[hand];
          patchLayer(layer.id, { items: Object.keys(items).length ? items : undefined });
        };
        const open = tuning[hand] ?? GRIP_PARTS.some((part) => layer.props[`${hand}${part}`] !== undefined || layer.links?.[`${hand}${part}`]);
        return <Fragment key={hand}><Row label={label} bind={item ? <Button size="icon-xs" variant="ghost" aria-label={t('anim.role.clear', { label })} data-testid={`${id}-clear`} onClick={() => change()}><X /></Button> : <span className="size-5 shrink-0" aria-hidden="true" />}>
          {item ? <ItemPicker value={typeof item === 'string' ? item : item.id} onChange={change} label={label} testId={id} /> :
            <Button size="sm" variant="ghost" className="h-control w-full justify-start border border-dashed border-border text-fg-muted" data-testid={`${id}-add`} onClick={() => change(fox ? 'minecraft:apple' : hand === 'mainHand' ? 'minecraft:iron_sword' : 'minecraft:shield')}><Plus />{t('anim.role.addItem')}</Button>}
        </Row>
        {item && !fox && <Button size="sm" variant="ghost" className="ml-auto flex text-fg-muted" aria-expanded={open} data-testid={`${id}-tune`} onClick={() => tune({ ...tuning, [hand]: !open })}>
          <CaretDown className={cn('transition-transform', !open && '-rotate-90')} />{t('anim.role.tune', { label })}
        </Button>}
        {item && !fox && open && GRIP_PARTS.map((part) => track(`${hand}${part}`))}
        </Fragment>;
      })}
      <TextureRow layer={layer} />
      {!fox && (['head', 'chest', 'legs', 'feet'] as const).map((slot) => {
        const piece = armor[slot];
        const value = typeof piece === 'object' ? ('item' in piece ? 'item' : piece.material) : piece ?? 'none';
        const choices = ['none', ...ARMOR];
        if (slot === 'head') choices.push('turtle_scute', 'item');
        if (slot === 'chest' && layer.type === 'player') choices.push('elytra');
        const label = t(`anim.role.slot.${slot}`);
        const set = (next: string | { item: string }) => {
          const updated: Record<string, unknown> = { ...armor };
          if (next === 'none') delete updated[slot];
          else updated[slot] = next === 'item' ? { item: 'minecraft:carved_pumpkin' } : next;
          patchLayer(layer.id, { armor: Object.keys(updated).length ? updated : undefined });
        };
        return <Row key={slot} label={label}>
          <EnumField label={label} testId={`anim-role-${slot}`} value={value} options={choices.map((v) => ({ value: v, label: t(`anim.role.material.${v}`) }))} onChange={(v) => { if (v !== value) set(v); }} />
          {typeof piece === 'object' && 'item' in piece && <div className="mt-1"><ItemPicker value={typeof piece.item === 'string' ? piece.item : piece.item.id} label={label} onChange={(item) => set({ item })} /></div>}
        </Row>;
      })}
      {layer.type === 'player' && chest === 'elytra' && !layer.crouch && <Row label={t('anim.role.spread')}>
        <ScrubNumberField value={layer.elytraSpread} min={0} max={1} step={0.01} label={t('anim.role.spread')} testId="anim-role-spread" onChange={(elytraSpread) => patchLayer(layer.id, { elytraSpread })} />
      </Row>}
    </Group>
  );
}

/** 羊毛颜色：只给原版 16 种染料色（与 @allay/ui 的 dye 色板同值） */
function WoolField({ value, onChange }: { value: string; onChange(hex: string): void }) {
  const { t } = useTranslation();
  const current = value.toUpperCase();
  return (
    <div role="radiogroup" aria-label={t('anim.role.wool')} data-testid="anim-entity-color" className="grid grid-cols-8 gap-1 py-1">
      {WOOL_COLORS.map((c) => {
        const name = t(`editor.color.dye.${c.key}`);
        const checked = c.hex === current;
        return (
          <button key={c.key} type="button" role="radio" aria-checked={checked} aria-label={name} title={name} data-color={c.hex}
            className={cn('aspect-square w-full rounded-[4px] outline-offset-2 outline-primary focus-visible:outline-2', checked && 'outline-2')}
            style={{ background: c.hex }} onClick={() => !checked && onChange(c.hex)} />
        );
      })}
    </div>
  );
}

/** 不能设键的行在菱形按钮的位置留空，让同一组的标签左边对齐 */
function KeySpacer() {
  return <span className="size-5 shrink-0" aria-hidden="true" />;
}
