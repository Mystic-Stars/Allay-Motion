import { Button } from '@allay/ui/components/button';
import { BooleanField, EnumField, ItemPicker, ScrubNumberField } from '@allay/ui/editor';
import { cn } from '@allay/ui/lib/utils';
import { CaretDown, Plus, X } from '@phosphor-icons/react';
import { Fragment, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FLAGS, isObject, joinVariant, PICKS, splitVariant, type Joint } from '../../../shared/animation/creatures';
import { actionsOf, ARMOR, AXES, BEND_OF, defaultVariant, FALLS, GRIP_PARTS, isResting, jointsOf, rigOf, WOOL_COLORS, type ROLE_PROPS } from '../../../shared/animation/roles';
import { hasLimbs } from '../../../shared/animation/limbs';
import { trigger } from '../../app/registry';
import { CreaturePicker } from './CreaturePicker';
import { ContactFields } from './ContactFields';
import { RideField } from './FlightFields';
import { optionLabel } from './creatureLabels';
import { GazeFields, LimbFields } from './LimbFields';
import { CapeFields, SwayFields } from './SwayFields';
import { TextureRow } from './TextureRow';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { Group, jointName, patchLayer, Row } from './InspectorFields';

type Role = Extract<ResolvedLayer, { type: 'player' | 'entity' }>;
type Creature = Extract<Role, { type: 'entity' }>;

export function CreatureFields({ layer }: { layer: Creature }) {
  const { t } = useTranslation();
  const rig = rigOf(layer);
  const set = (fields: Record<string, unknown>) => patchLayer(layer.id, fields);
  // 和不写时一样的值不写
  const control = (key: string, value: boolean | number, fallback: boolean | number) => {
    const { [key]: _old, ...rest } = layer.controls as Record<string, unknown> | undefined ?? {};
    const controls = value === fallback ? rest : { ...rest, [key]: value };
    set({ controls: Object.keys(controls).length ? controls : undefined });
  };
  const parts = splitVariant(layer.entity, layer.variant ?? defaultVariant(layer.entity)) ?? [];
  // 没有职业就没有等级
  const tail = parts.findIndex((p, i) => i > 0 && (p === '' || p === '/nitwit'));
  const axes = tail < 0 ? rig.variants : rig.variants.slice(0, tail + 1);
  return (
    <>
      <Row label={t(isObject(layer.entity) ? 'anim.creatures.object' : 'anim.layerTypes.entity')}>
        {/* 不兼容的装备、变种和控制量由命令层统一清理（retargetCreature），这里只传种类 */}
        <CreaturePicker value={layer.entity} onChange={(entity) => set({ entity })} />
      </Row>
      {axes.map((options, i) => {
        if (options.length < 2) return null;
        const label = i === 0 ? t('anim.props.variant') : t(`anim.creatures.axes.${rig.axes![i - 1]!}`);
        return <Row key={i} label={label}>
          <EnumField label={label} testId={i === 0 ? 'anim-entity-variant' : `anim-entity-${rig.axes![i - 1]!}`} value={parts[i]!}
            options={options.map((value) => ({ value, label: optionLabel(t, layer.entity, value) }))}
            onChange={(value) => set({ variant: joinVariant(rig.variants.map((axis, k) => (k === i ? value : parts[k] ?? axis[0]!))) })} />
        </Row>;
      })}
      {rig.baby && <Row label={t('anim.props.baby')}>
        <BooleanField value={layer.baby} label={t('anim.props.baby')} testId="anim-entity-baby" onChange={(baby) => set({ baby })} />
      </Row>}
      {layer.entity === 'minecraft:sheep' && <Row label={t('anim.role.wool')}>
        <WoolField value={layer.color ?? WOOL_COLORS[0]!.hex} onChange={(color) => set({ color })} />
      </Row>}
      {PICKS.map((key) => {
        const pick = rig.picks?.[key];
        if (!pick || layer.baby) return null;
        const label = t(`anim.creatures.picks.${key}`);
        return <Row key={key} label={label}>
          <EnumField label={label} testId={`anim-role-${key}`} value={String(layer.controls?.[key] ?? pick[1])}
            options={pick[0].map((value, i) => ({ value: String(i), label: optionLabel(t, layer.entity, value) }))} onChange={(v) => control(key, Number(v), pick[1])} />
        </Row>;
      })}
      {FLAGS.map((key) => {
        const fallback = rig.flags?.[key];
        if (fallback === undefined || (layer.baby && key !== 'aggressive')) return null;
        // 有人骑只影响缰绳和护目镜：没有鞍、挽具时看不出来
        if (key === 'ridden' && !(layer.entity === 'minecraft:happy_ghast' ? parts[0] !== 'default' : layer.controls?.saddle)) return null;
        const label = t(`anim.creatures.flags.${key}`);
        return <Row key={key} label={label}>
          <BooleanField value={layer.controls?.[key] ?? fallback} label={label} testId={`anim-role-${key}`} onChange={(v) => control(key, v, fallback)} />
        </Row>;
      })}
      {rig.poses && <Row label={t('anim.role.pose')}>
        <EnumField value={String(layer.controls?.pose ?? 0)} label={t('anim.role.pose')} testId="anim-role-pose"
          options={rig.poses.map(({ key }, i) => ({ value: String(i), label: t(`anim.creatures.poses.${key}`) }))} onChange={(v) => control('pose', Number(v), 0)} />
      </Row>}
    </>
  );
}

export function PoseFields({ layer, inScene, track }: { layer: Role; inScene: boolean; track(prop: typeof ROLE_PROPS[number]): ReactNode }) {
  const { t } = useTranslation();
  const [picked, select] = useState<Joint>('head');
  const joints = jointsOf(layer);
  const joint = joints.includes(picked) ? picked : joints[0];
  const rig = rigOf(layer);
  // 姿势不许走时，写着的行走、奔跑按待机画
  const actions = actionsOf(layer);
  const action = actions.includes(layer.action) ? layer.action : 'idle';
  const moves = (value: string) => (value === 'walk' ? rig.gait?.kind ?? 'walk' : rig.gait && rig.gait.kind !== 'walk' ? `${rig.gait.kind}Run` : 'run');
  const resting = layer.type === 'entity' && isResting(layer);
  // 箭、矿车这些自己不动的，没有动作可选
  const lifeless = layer.type === 'entity' && isObject(layer.entity) && !rig.poses && !rig.always;
  const hint = useId();
  const bend = joint && (layer.type === 'player' || rig.limbs) ? BEND_OF[joint] : undefined;
  const set = (fields: Record<string, unknown>) => patchLayer(layer.id, fields);
  return (
    <Group id="pose" title={t('anim.role.motion')}>
      {/* 坐下、睡觉时动作和速度不起作用：仍显示当前值，但禁用并说明原因 */}
      {!lifeless && <div inert={resting} aria-disabled={resting || undefined} aria-describedby={resting ? hint : undefined} data-testid="anim-role-gait" className={cn('flex flex-col', resting && 'opacity-50')}>
        <Row label={t('anim.role.action')} lead={<KeySpacer />}>
          <EnumField value={action} label={t('anim.role.action')} testId="anim-role-action" options={actions.map((value) => ({ value, label: t(value === 'still' || value === 'idle' ? `anim.role.${value}` : `anim.creatures.moves.${moves(value)}`) }))} onChange={(action) => set({ action })} />
        </Row>
        {action !== 'still' && <Row label={t('anim.role.speed')} lead={<KeySpacer />}>
          <ScrubNumberField value={layer.speed} min={0} max={4} step={0.05} unit="×" label={t('anim.role.speed')} testId="anim-role-speed" onChange={(speed) => set({ speed })} />
        </Row>}
      </div>}
      {resting
        ? <div className="grid grid-cols-[minmax(72px,30%)_1fr] gap-2.5 py-1.5"><p id={hint} className="col-start-2 text-xs leading-relaxed text-fg-muted" data-testid="anim-role-resting">{t('anim.role.resting')}</p></div>
        : (action === 'walk' || action === 'run') && track('stride')}
      {layer.type === 'player' && <Row label={t('anim.role.crouch')} lead={<KeySpacer />}>
        <BooleanField value={layer.crouch} label={t('anim.role.crouch')} testId="anim-role-crouch" onChange={(crouch) => set({ crouch })} />
      </Row>}
      {track('hurt')}
      {track('fall')}
      <Row label={t('anim.hit.to')} lead={<KeySpacer />}>
        <EnumField value={layer.fallTo ?? 'right'} label={t('anim.hit.to')} testId="anim-fall-to" options={FALLS.map((value) => ({ value, label: t(`anim.hit.sides.${value}`) }))} onChange={(v) => set({ fallTo: v === 'right' ? undefined : v })} />
      </Row>
      <Row label={t('anim.hit.quick')} lead={<KeySpacer />}>
        <div className="flex gap-1">
          {(['hit', 'death'] as const).map((kind) => <Button key={kind} size="sm" variant="secondary" className="min-w-0 flex-1" title={t(`anim.hit.${kind}Hint`)} data-testid={`anim-strike-${kind}`} onClick={() => trigger('animStrike', { layer: layer.id, kind })}>{t(`anim.hit.${kind}`)}</Button>)}
        </div>
      </Row>
      <RideField layer={layer} lead={<KeySpacer />} />
      {inScene && <Row label={t('anim.role.ground')} lead={<KeySpacer />}>
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" className="min-w-0 flex-1" title={t('contactsFlow.groundHint')} data-testid="anim-role-ground" onClick={() => trigger('animGroundLayer', { layer: layer.id })}>{t('anim.role.groundNow')}</Button>
          <Button size="sm" variant="secondary" className="min-w-0 flex-1" title={t('contactsFlow.groundPathHint')} data-testid="anim-role-ground-path" onClick={() => trigger('animGroundLayer', { layer: layer.id, path: true })}>{t('anim.role.groundPath')}</Button>
        </div>
      </Row>}
      {!resting && hasLimbs(layer) && <ContactFields layer={layer.id} />}
      {joint && <Row label={t('anim.role.joint')} lead={<KeySpacer />}>
        <EnumField value={joint} label={t('anim.role.joint')} testId="anim-role-joint" onChange={(v) => select(v as typeof joint)}
          options={joints.map((value) => ({ value, label: t(`anim.role.${jointName(layer, value)}`) }))} />
      </Row>}
      {joint && AXES.map((axis) => track(`${joint}${axis}`))}
      {bend && track(bend)}
      {joint && <SwayFields key={`sway-${joint}`} sway={layer.sway?.[joint]} lead={<KeySpacer />} onChange={(value) => {
        const { [joint]: _old, ...rest } = layer.sway ?? {};
        const sway = value ? { ...rest, [joint]: value } : rest;
        set({ sway: Object.keys(sway).length > 0 ? sway : undefined });
      }} />}
      {joint === 'head' && <GazeFields layer={layer} lead={<KeySpacer />} track={track} />}
      {joint && bend && hasLimbs(layer) && <LimbFields layer={layer} joint={joint} lead={<KeySpacer />} track={track} />}
    </Group>
  );
}

export function GearFields({ layer, track }: { layer: Role; track(prop: typeof ROLE_PROPS[number]): ReactNode }) {
  const { t } = useTranslation();
  const [tuning, tune] = useState<Partial<Record<'mainHand' | 'offHand', boolean>>>({});
  const rig = rigOf(layer);
  const player = layer.type === 'player';
  const { mouth } = rig;
  const hands = player || rig.hands ? (['mainHand', 'offHand'] as const) : mouth ? (['mainHand'] as const) : [];
  const slots = player || rig.armor ? (['head', 'chest', 'legs', 'feet'] as const) : rig.hat ? (['head'] as const) : [];
  const armor = layer.armor ?? {};
  const chest = typeof armor.chest === 'object' ? armor.chest.material : armor.chest;
  if (hands.length + slots.length === 0) return null;
  return (
    <Group id="gear" title={t('anim.role.gear')}>
      {hands.map((hand) => {
        const item = layer.items?.[hand];
        const label = t(`anim.role.${mouth ? (layer.type === 'entity' && layer.entity === 'minecraft:item_frame' ? 'framed' : 'mouth') : hand}`);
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
            <Button size="sm" variant="ghost" className="h-control w-full justify-start border border-dashed border-border text-fg-muted" data-testid={`${id}-add`} onClick={() => change(mouth ? 'minecraft:apple' : hand === 'mainHand' ? 'minecraft:iron_sword' : 'minecraft:shield')}><Plus />{t('anim.role.addItem')}</Button>}
        </Row>
        {item && !mouth && <Button size="sm" variant="ghost" className="ml-auto flex text-fg-muted" aria-expanded={open} data-testid={`${id}-tune`} onClick={() => tune({ ...tuning, [hand]: !open })}>
          <CaretDown className={cn('transition-transform', !open && '-rotate-90')} />{t('anim.role.tune', { label })}
        </Button>}
        {item && !mouth && open && GRIP_PARTS.map((part) => track(`${hand}${part}`))}
        </Fragment>;
      })}
      {layer.type === 'player' && <CapeFields layer={layer} />}
      <TextureRow layer={layer} />
      {slots.map((slot) => {
        const piece = armor[slot];
        const value = typeof piece === 'object' ? ('item' in piece ? 'item' : piece.material) : piece ?? 'none';
        const choices = ['none'];
        if (player || rig.armor) choices.push(...ARMOR, ...(slot === 'head' ? ['turtle_scute'] : []));
        if (slot === 'head' && (player || rig.hat)) choices.push('item');
        if (slot === 'chest' && player) choices.push('elytra');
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
