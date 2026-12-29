// “添加 → 事件编排”：编辑草稿，确认后一次性提交。已手改的片段可以沿用设置再放一份。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { BlockPicker, BooleanField, EnumField, ItemPicker, ScrubNumberField, SkinField, SoundField } from '@allay/ui/editor';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cuePreviewTime, eventCaption, eventCues, eventEnd } from '../../../shared/animation/event-cues';
import { contactLayout, readDuelPair } from '../../../shared/animation/event-contact';
import { defaultDuel, defaultMining, EVENT_ATTACKS, EVENT_CAMERAS, EVENT_ENDINGS, EVENT_TARGETS, HOTBAR, PAIRING, type EventInput, type EventPlan } from '../../../shared/animation/event-plan';
import { canReviseEvent, eventDurationIssue, eventGroup, type EventError, type EventGroup } from '../../../shared/animation/event-sequence';
import { docDuration } from '../../../shared/animation/resolve';
import { MAX_ANIMATION_DURATION, type AnimationDoc } from '../../../shared/animation/schema';
import { dispatch } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { eventName, EventResult, useEventEditor } from './commands-events';
import { EventDescription } from './EventDescription';
import { easeEval } from './easeEval';
import { EventPreview } from './EventPreview';
import { TimeField, useTimeUnits } from './TimeField';
import { useAnimationUi } from './uiState';

const close = () => useEventEditor.setState({ revision: null });
const label = (id: string) => `eventsFlow.${id}`;
const test = (id: string) => `event-${id}`;

function Row({ id, children }: { id: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="grid min-w-0 grid-cols-[35%_minmax(0,1fr)] items-center gap-2">
      <span className="text-xs leading-tight text-fg-muted">{t(label(id))}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

type Actor = EventInput['lead'];
const skin = (role: 'lead' | 'rival'): Actor => ({ source: 'default', model: role === 'lead' ? 'wide' : 'slim' });

function ActorField({ role, players, value, miner, onChange }: { role: 'lead' | 'rival'; players: { id: string; name: string }[]; value: Actor; miner?: boolean; onChange(v: Actor): void }) {
  const { t } = useTranslation();
  const key = miner ? 'names.miner' : role;
  return (
    <Row id={key}>
      {players.length > 0 && (
        <EnumField value={'layer' in value ? value.layer : '@skin'} label={t(label(key))} testId={test(role)}
          options={[{ value: '@skin', label: t('eventsFlow.chooseSkin') }, ...players.map((p) => ({ value: p.id, label: p.name + ' · ' + p.id }))]}
          onChange={(id) => onChange(id === '@skin' ? skin(role) : { layer: id })} />
      )}
      {'source' in value && <div className={players.length ? 'mt-1' : ''}>
        <SkinField value={value} onChange={onChange} label={t(label(key))} testId={test(role + '-skin')} />
      </div>}
    </Row>
  );
}

function EventSettings({ doc, group, revision }: { doc: AnimationDoc; group: EventGroup | undefined; revision: number }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const stale = useProjectStore((s) => s.revision !== revision || !!s.template?.animation?.issues.length);
  const [start] = useState(() => useTransportStore.getState().time);
  const players = useMemo(() => doc.layers.filter((l) => l.type === 'player'), [doc]);
  const mayReplace = useMemo(() => group && canReviseEvent(doc, group.id, eventName), [doc, group]);
  const role = (key: 'lead' | 'rival'): Actor => {
    const id = group ? group.id + '-' + key : useAnimationUi.getState().layers.filter((id) => players.some((p) => p.id === id))[key === 'lead' ? 0 : 1];
    return id && players.some((p) => p.id === id) ? { layer: id } : skin(key);
  };
  const [lead, setLead] = useState<Actor>(() => role('lead'));
  const [rival, setRival] = useState<Actor>(() => role('rival'));
  const [initialPair] = useState(() => !group && 'layer' in lead && 'layer' in rival
    ? readDuelPair(doc, defaultDuel(start), lead.layer, rival.layer, easeEval) : undefined);
  const [plan, setPlan] = useState<EventPlan>(() => group?.eventSequence.plan ?? initialPair?.plan ?? defaultDuel(start));
  const [pairStatus, setPairStatus] = useState<ReturnType<typeof readDuelPair> | undefined>(initialPair);
  const [failure, setFailure] = useState<EventError | null>(null);
  const [preview, showPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, confirmRemove] = useState(false);
  const update = (next: EventPlan) => { setPlan(next); setFailure(null); setPairStatus(undefined); };
  const pair = plan.kind === 'duel' ? contactLayout(plan) : null;
  const samePlayer = plan.kind === 'duel' && 'layer' in lead && 'layer' in rival && lead.layer === rival.layer;
  function readPair() {
    if (plan.kind !== 'duel' || !('layer' in lead) || !('layer' in rival)) return;
    const result = readDuelPair(doc, plan, lead.layer, rival.layer, easeEval);
    if (result) update(result.plan);
    setPairStatus(result);
  }
  const end = eventEnd(plan);
  const error = stale ? 'changed' : samePlayer ? 'samePlayer' : eventDurationIssue(doc, end) ?? (plan.kind === 'mine' && !plan.achievement.trim() ? 'invalid' : null);
  const blocked = saving || !!error;
  const draft = useMemo<EventInput>(() => ({ revision, plan, lead, ...(plan.kind === 'duel' && { rival }) }), [revision, plan, lead, rival]);
  const previewInput = useMemo(() => mayReplace && group ? { ...draft, replace: group.id } : draft, [draft, group, mayReplace]);
  const save = async (mode: 'add' | 'update' | 'remove') => {
    if (saving || stale || (mode !== 'remove' && blocked) || (mode !== 'add' && !mayReplace)) return;
    setSaving(true);
    try {
      const result = EventResult.parse(mode === 'remove' && group
        ? await dispatch('animRemoveEvent', { id: group.id, revision })
        : await dispatch('animArrangeEvent', mode === 'update' ? previewInput : draft));
      if ('error' in result) setFailure(result.error);
      else close();
    } catch {
      setFailure('commit');
    } finally {
      setSaving(false);
    }
  };

  const specs = (id: string) => ({ label: t(label(id)), testId: test(id) });
  const number = (id: string, value: number, min: number, max: number, step: number, change: (v: number) => void, unit = '') => (
    <Row id={id}><ScrubNumberField {...specs(id)} value={value} min={min} max={max} step={step} decimals={step === 1 ? 0 : 2} unit={unit} onChange={(v) => change(step === 1 ? Math.round(v) : v)} /></Row>
  );
  const toggle = (id: string, value: boolean, onChange: (v: boolean) => void) => (
    <Row id={id}><BooleanField {...specs(id)} value={value} onChange={onChange} /></Row>
  );
  const choice = <T extends string>(id: string, value: T, list: readonly T[], change: (v: T) => void) => (
    <Row id={id}><EnumField {...specs(id)} value={value} options={list.map((v) => ({ value: v, label: t(label('options.' + v)) }))}
      onChange={(v) => { const found = list.find((k) => k === v); if (found) change(found); }} /></Row>
  );
  const item = (id: string, value: string, onChange: (v: string) => void) => (
    <Row id={id}><ItemPicker {...specs(id)} value={value} onChange={onChange} /></Row>
  );
  const seconds = t('anim.quick.secondsUnit');
  const blocks = t('eventsFlow.blocks');
  const cues = eventCues(plan);
  const steps = [...new Map(cues.map((c) => [c.label, c])).values()];
  const cue = cues.find((c) => c.key === preview);
  return (
    <>
      <div className="min-h-0 space-y-3 overflow-y-auto px-0.5 pb-1">
        {!group && <EventDescription start={plan.at} apply={(next) => { update(next); showPreview(null); }} />}
        {!group && <div className="flex gap-1 rounded-lg bg-well p-1">
          {(['duel', 'mine'] as const).map((kind) => (
            <Button key={kind} className="flex-1" variant="ghost" aria-pressed={plan.kind === kind} data-testid={test(kind)}
              onClick={() => { if (kind !== plan.kind) update(kind === 'duel' ? defaultDuel(plan.at) : defaultMining(plan.at, t('eventsFlow.defaultAchievement'))); }}>
              {t(`eventsFlow.names.${kind}`)}
            </Button>
          ))}
        </div>}
        <ol className="flex flex-wrap gap-1 rounded-lg bg-surface-1 p-1.5 text-xs" aria-label={t('eventsFlow.schedule')} data-testid="event-cues">
          {cues.map((cue) => (
            <li key={cue.key} className="flex-auto">
              <Button variant="ghost" aria-pressed={cue.key === preview} disabled={!!error} title={t('eventsFlow.preview')}
                data-testid={test('cue-' + cue.key)} className="h-auto min-h-10 w-full flex-col items-start gap-0.5 px-2 py-1 text-xs"
                onClick={() => showPreview(preview === cue.key ? null : cue.key)}>
                <span>{t(label('names.' + eventCaption(plan, cue.label)))}</span><span className="num text-fg-subtle">{format(cue.at)}</span>
              </Button>
            </li>
          ))}
        </ol>
        {cue && !error && <EventPreview doc={doc} input={previewInput} at={cuePreviewTime(plan, cue)} />}
        <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2">
          <div className="grid min-w-0 gap-1.5">
            <ActorField role="lead" miner={plan.kind === 'mine'} players={players} value={lead} onChange={(value) => { setLead(value); setPairStatus(undefined); }} />
            {plan.kind === 'duel' ? <>
              {item('weapon', plan.weapon, (weapon) => update({ ...plan, weapon, pairing: { ...PAIRING, ...plan.pairing, reach: undefined } }))}
              <ActorField role="rival" players={players} value={rival} onChange={(value) => { setRival(value); setPairStatus(undefined); }} />
              {item('rivalWeapon', plan.rivalWeapon, (rivalWeapon) => update({ ...plan, rivalWeapon, pairing: { ...PAIRING, ...plan.pairing, rivalReach: undefined } }))}
              <div className="flex flex-wrap gap-1">
                <Button variant="secondary" size="sm" data-testid="event-swap" onClick={() => {
                  setLead(rival); setRival(lead);
                  update({ ...plan, weapon: plan.rivalWeapon, rivalWeapon: plan.weapon, pairing: {
                    ...PAIRING, ...plan.pairing, reach: plan.pairing?.rivalReach, rivalReach: plan.pairing?.reach, reverse: !plan.pairing?.reverse,
                  } });
                }}>{t('eventsFlow.swap')}</Button>
                {'layer' in lead && 'layer' in rival && <Button variant="secondary" size="sm" data-testid="event-read-pair" disabled={samePlayer} onClick={readPair}>{t('eventsFlow.readPair')}</Button>}
              </div>
              {pairStatus !== undefined && <p className="text-xs text-fg-muted" role="status">{pairStatus === null ? t('eventsFlow.pairUnavailable')
                : t(pairStatus.spacing === pairStatus.plan.distance ? 'eventsFlow.pairReady' : 'eventsFlow.pairClamped', {
                  measured: pairStatus.spacing, distance: pairStatus.plan.distance,
                })}</p>}
              {choice('attack', plan.pairing?.attack ?? 'sweep', EVENT_ATTACKS, (attack) => update({ ...plan, pairing: { ...plan.pairing, attack } }))}
              {toggle('shield', plan.shield, (shield) => update({ ...plan, shield }))}
              {pair && <details>
                <summary className="min-h-6 cursor-pointer py-1 text-xs font-medium text-fg-muted hover:text-foreground" data-testid="event-reach-options">{t('eventsFlow.reachTitle')}</summary>
                <div className="grid gap-1.5">
                  {number('reach', pair.lead, 0.3, 1.35, 0.01, (reach) => update({ ...plan, pairing: { ...PAIRING, ...plan.pairing, reach } }), blocks)}
                  {number('rivalReach', pair.rival, 0.3, 1.35, 0.01, (rivalReach) => update({ ...plan, pairing: { ...PAIRING, ...plan.pairing, rivalReach } }), blocks)}
                  {toggle('reverse', !!plan.pairing?.reverse, (reverse) => update({ ...plan, pairing: { ...PAIRING, ...plan.pairing, reverse } }))}
                  <p className="text-xs text-fg-subtle" data-testid="event-contact-gap">{t('eventsFlow.reachHint', { gap: (2 * pair.guard).toFixed(2) })}</p>
                </div>
              </details>}
              {number('distance', plan.distance, 3, 12, 0.1, (distance) => update({ ...plan, distance }), blocks)}
              {number('impact', plan.impact, 0.85, 2.5, 0.05, (impact) => update({ ...plan, impact }), seconds)}
              {choice('target', plan.target, EVENT_TARGETS, (target) => update({ ...plan, target }))}
              {number('knockback', plan.knockback, 0.75, 3.5, 0.05, (knockback) => update({ ...plan, knockback }), blocks)}
              {number('hurt', plan.hurt, 0, 1, 0.05, (hurt) => update({ ...plan, hurt }))}
              {choice('ending', plan.ending, EVENT_ENDINGS, (ending) => update({ ...plan, ending }))}
            </> : <>
              {item('tool', plan.tool, (tool) => update({ ...plan, tool }))}
              <Row id="block"><BlockPicker {...specs('block')} value={plan.block} onChange={(block) => update({ ...plan, block })} /></Row>
              {item('loot', plan.loot, (loot) => update({ ...plan, loot }))}
              {number('swings', plan.swings, 1, 8, 1, (swings) => update({ ...plan, swings }))}
              {number('period', plan.period, 0.3, 0.9, 0.01, (period) => update({ ...plan, period }), seconds)}
              {number('pieces', plan.pieces, 2, 6, 1, (pieces) => update({ ...plan, pieces }))}
              <Row id="achievement"><Input aria-label={t('eventsFlow.achievement')} data-testid="event-achievement" maxLength={36} value={plan.achievement}
                onChange={(e) => update({ ...plan, achievement: e.currentTarget.value })} /></Row>
              {toggle('hotbar', !!plan.hotbar, (on) => update({ ...plan, hotbar: on ? { ...HOTBAR } : undefined }))}
              {plan.hotbar && <>
                {number('slot', plan.hotbar.slot, 1, 9, 1, (slot) => update({ ...plan, hotbar: { ...HOTBAR, ...plan.hotbar, slot } }))}
                {number('travel', plan.hotbar.travel, 0.35, 1.3, 0.01, (travel) => update({ ...plan, hotbar: { ...HOTBAR, ...plan.hotbar, travel } }), seconds)}
              </>}
            </>}
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Row id="at"><TimeField {...specs('at')} value={plan.at} min={0} max={MAX_ANIMATION_DURATION} step={0.01} decimals={4} onChange={(at) => update({ ...plan, at })} /></Row>
            {number('speed', plan.speed, 0.5, 2, 0.05, (speed) => update({ ...plan, speed }), '×')}
            <details>
              <summary className="min-h-6 cursor-pointer py-1 text-xs font-medium text-fg-muted hover:text-foreground" data-testid="event-step-times">{t('eventsFlow.timing')}</summary>
              <div className="grid gap-1.5">
                <p className="text-xs text-fg-subtle">{t('eventsFlow.timingHint')}</p>
                {steps.map((c) => <Row key={c.label} id={'names.' + eventCaption(plan, c.label)}>
                  <ScrubNumberField label={t(label('names.' + eventCaption(plan, c.label)))} testId={test('speed-' + c.label)} min={0.5} max={1.5}
                    value={plan.stepSpeeds?.[c.label] ?? 1} step={0.05} decimals={2} unit="×"
                    onChange={(speed) => update({ ...plan, stepSpeeds: { ...plan.stepSpeeds, [c.label]: speed } })} />
                </Row>)}
                {plan.stepSpeeds && <Button variant="ghost" size="sm" onClick={() => update({ ...plan, stepSpeeds: undefined })}>{t('eventsFlow.resetTiming')}</Button>}
              </div>
            </details>
            {choice('camera', plan.camera, EVENT_CAMERAS, (camera) => update({ ...plan, camera }))}
            {plan.kind === 'mine' && plan.camera !== 'steady' && toggle('quickZoom', !!plan.quickZoom, (quickZoom) => update({ ...plan, quickZoom }))}
            {toggle('backdrop', plan.backdrop, (backdrop) => update({ ...plan, backdrop }))}
            {toggle('particles', plan.particles, (particles) => update({ ...plan, particles }))}
            {toggle('markers', plan.markers, (markers) => update({ ...plan, markers }))}
            {toggle('sound', plan.sound, (sound) => update({ ...plan, sound }))}
            {plan.sound && number('gain', plan.gain, 0, 1.5, 0.05, (gain) => update({ ...plan, gain }), '×')}
            {plan.sound && <details>
              <summary className="min-h-6 cursor-pointer py-1 text-xs font-medium text-fg-muted hover:text-foreground" data-testid="event-sounds">{t('eventsFlow.sounds')}</summary>
              <div className="grid min-w-0 gap-1.5 py-1">
                {steps.map((c) => (
                  <Row key={c.label} id={'names.' + eventCaption(plan, c.label)}>
                    <SoundField {...specs('names.' + c.label)} label={t(label('names.' + eventCaption(plan, c.label)))} value={c.sound ?? null} onChange={(sound) => update({ ...plan, soundOverrides: { ...plan.soundOverrides, [c.label]: sound } })} />
                  </Row>
                ))}
                {plan.soundOverrides && <Button variant="ghost" size="sm" data-testid="event-reset-sounds" onClick={() => update({ ...plan, soundOverrides: undefined })}>
                  {t('eventsFlow.resetSounds')}
                </Button>}
              </div>
            </details>}
            <p className="text-xs leading-relaxed text-fg-subtle">{t('eventsFlow.hint')}</p>
          </div>
        </div>
      </div>
      <div className="space-y-1 text-xs leading-snug" aria-live="polite">
        {group && !mayReplace && <p className="text-warning" data-testid="event-copy-only">{t('eventsFlow.errors.edited')}</p>}
        {(error ?? failure) && <p className="text-danger" role="alert" data-testid="event-error">{t(`eventsFlow.errors.${error ?? failure}`)}</p>}
        {removing && <p className="text-warning" role="alert">{t('eventsFlow.confirmRemove')}</p>}
        {!error && !removing && <p className="text-fg-muted" data-testid="event-range">
          {t(end > docDuration(doc) ? 'eventsFlow.extend' : 'eventsFlow.range', { start: format(plan.at), end: format(end) })}
        </p>}
      </div>
      <DialogFooter className="mt-0">
        {removing ? <>
          <Button variant="ghost" onClick={() => confirmRemove(false)}>{t('anim.menu.cancel')}</Button>
          <Button variant="destructive" data-testid="event-remove-confirm" disabled={saving || stale} onClick={() => void save('remove')}>{t('eventsFlow.remove')}</Button>
        </> : <>
          {mayReplace && <Button variant="ghost" className="mr-auto text-danger" data-testid="event-remove" disabled={saving || stale} onClick={() => confirmRemove(true)}>{t('eventsFlow.remove')}…</Button>}
          <Button variant="ghost" onClick={close}>{t('anim.menu.cancel')}</Button>
          <Button variant={mayReplace ? 'ghost' : 'secondary'} data-testid="event-add" disabled={blocked} onClick={() => void save('add')}>{t(group ? 'eventsFlow.copy' : 'eventsFlow.add')}</Button>
          {mayReplace && <Button variant="secondary" data-testid="event-update" disabled={blocked} onClick={() => void save('update')}>{t('eventsFlow.update')}</Button>}
        </>}
      </DialogFooter>
    </>
  );
}

function DialogBody({ doc, revision }: { doc: AnimationDoc; revision: number }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const groups = doc.layers.filter(eventGroup);
  const [chosen, choose] = useState(() => {
    const byId = new Map(doc.layers.map((l) => [l.id, l]));
    for (let layer = byId.get(useAnimationUi.getState().layer ?? ''); layer; layer = byId.get(layer.parent ?? '')) if (eventGroup(layer)) return layer.id;
    return '@new';
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="w-[766px] gap-3" data-testid="event-composer" closeLabel={t('anim.menu.cancel')}>
        <div className="space-y-1">
          <DialogTitle>{t('eventsFlow.title')}</DialogTitle>
          <DialogDescription>{t('eventsFlow.description')}</DialogDescription>
        </div>
        {groups.length > 0 && (
          <EnumField value={chosen} onChange={choose} label={t('eventsFlow.sequence')} testId="event-sequence"
            options={[{ value: '@new', label: t('eventsFlow.new') }, ...groups.map((g) => ({ value: g.id, label: [g.name, format(g.eventSequence.plan.at), g.id].join(' · ') }))]} />
        )}
        <EventSettings key={chosen} doc={doc} group={groups.find((g) => g.id === chosen)} revision={revision} />
      </DialogContent>
    </Dialog>
  );
}

export function EventComposer() {
  const revision = useEventEditor((s) => s.revision);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  return revision !== null && doc && !doc.cover ? <DialogBody key={revision} doc={doc} revision={revision} /> : null;
}
