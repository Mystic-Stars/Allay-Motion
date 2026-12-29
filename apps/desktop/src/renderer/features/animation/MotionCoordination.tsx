import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { BooleanField, EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MotionRole } from '../../../shared/animation/motion-clips';
import { motionClipEnd } from '../../../shared/animation/motion-math';
import { MAX_ANIMATION_DURATION, type AnimationDoc, type MotionClip } from '../../../shared/animation/schema';
import { dispatch } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { editTime } from './composition';
import { easeEval } from './easeEval';
import { InspectorQuery, Row } from './InspectorFields';
import { coordinationContext, coordinationMessage } from './motionActions';
import { activeMotions, automaticFade, canHandoff, defaultPoint, motionPartners, planCoordination, type Coordination } from './motionCoordinationPlan';
import { currentAnimation } from './source';
import { TimeField, useTimeUnits } from './TimeField';
import { useAnimationUi } from './uiState';

interface Props { doc: AnimationDoc; role: MotionRole; selected: MotionClip | undefined }
type Open = { mode: 'transition' | 'pair'; at: number; fps: number; inside: string | null; doc: AnimationDoc };

export function MotionCoordination({ doc, role, selected }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Open | null>(null);
  const start = (mode: Open['mode']) => {
    useTransportStore.getState().setPlaying(false);
    setOpen({ mode, at: editTime(), fps: useProjectStore.getState().output.fps, inside: useAnimationUi.getState().inside, doc });
  };
  return (
    <div className="grid grid-cols-2 gap-1.5 py-1">
      <Button size="sm" variant="secondary" disabled={activeMotions(role).length < 2} title={t('clipsFlow.coordinate.transitionHint')} data-testid="motion-transition" onClick={() => start('transition')}>{t('clipsFlow.coordinate.transition')}</Button>
      <Button size="sm" variant="secondary" title={t('clipsFlow.coordinate.pairHint')} data-testid="motion-pair" onClick={() => start('pair')}>{t('clipsFlow.coordinate.pair')}</Button>
      {open && <CoordinationDialog doc={doc} role={role} selected={selected} open={open} close={() => setOpen(null)} />}
    </div>
  );
}

function CoordinationDialog({ doc, role, selected, open, close }: Props & { open: Open; close(): void }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const ctx = useMemo(() => coordinationContext(open.fps, open.inside), [open.fps, open.inside]);
  const fps = useProjectStore((s) => s.output.fps);
  const inside = useAnimationUi((s) => s.inside);
  const stale = open.doc !== doc || inside !== open.inside || fps !== open.fps;
  const actors = useMemo(() => motionPartners(doc, role), [doc, role]);
  const active = activeMotions(role);
  const current = active.find((c) => c.id === selected?.id) ?? active[0];
  const adjacent = active.slice(0, -1);
  const receivers = canHandoff(role) ? actors.filter(canHandoff) : [];
  const animated = current ? actors.filter((l) => activeMotions(l).length) : [];
  const handoff = (): Coordination | null => receivers[0] ? {
    kind: 'handoff', layer: role.id, partner: receivers[0].id, at: open.at, speed: 1, otherSpeed: 1, mirror: false, otherMirror: false, mark: false,
  } : null;
  const align = (): Coordination | null => {
    const partner = animated[0];
    const other = partner && activeMotions(partner)[0];
    if (!current || !partner || !other) return null;
    const point = defaultPoint(current);
    const otherPoint = defaultPoint(other);
    return {
      kind: 'align', layer: role.id, first: current.id, partner: partner.id, second: other.id, mark: false, point, otherPoint,
      at: Math.max(current.at + point / current.speed, otherPoint / other.speed),
    };
  };
  const transition = (id?: string): Coordination | null => {
    const first = adjacent.find((c) => c.id === id) ?? adjacent.at(-1);
    const second = first && active[active.indexOf(first) + 1];
    if (!first || !second) return null;
    return { kind: 'transition', layer: role.id, first: first.id, second: second.id, at: first.at, mark: false };
  };
  const [request, setRequest] = useState(() => open.mode === 'transition' ? transition(current?.id) : handoff() ?? align());
  const [mix, setMix] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (next: Coordination | null) => {
    setRequest(next);
    setMix(false);
  };
  const other = request && request.kind !== 'transition' ? actors.find((r) => r.id === request.partner) : role;
  const right = other ? activeMotions(other) : [];
  const first = request && request.kind !== 'handoff' ? active.find((o) => o.id === request.first) : undefined;
  const second = request && request.kind !== 'handoff' ? right.find((o) => o.id === request.second) : undefined;
  const plan = useMemo(() => !stale && request ? planCoordination(doc, request, ctx, easeEval) : null, [doc, request, ctx, stale]);
  const ready = plan && !('error' in plan) ? plan : null;
  const disabled = busy || !ready || (!!ready.conflicts.length && !mix);
  const submit = async () => {
    if (disabled || !ready || !request) return;
    if (currentAnimation()?.doc !== open.doc || useAnimationUi.getState().inside !== open.inside || useProjectStore.getState().output.fps !== open.fps) {
      notify('error', t('clipsFlow.coordinate.changed'));
      return;
    }
    setBusy(true);
    const done = await dispatch('animCoordinateMotions', { request, mix, extendTo: ready.extendTo }).catch(() => {
      notify('error', t('clipsFlow.coordinate.changed'));
      return false;
    });
    if (done) close();
    else setBusy(false);
  };
  const time = (key: string, value: number, change: (v: number) => void, max = MAX_ANIMATION_DURATION, min = 0) => {
    const label = t(`clipsFlow.coordinate.${key}`);
    return <Row label={label}><TimeField label={label} value={value} min={min} max={max} step={0.01} decimals={4} onChange={change} testId={`motion-coord-${key}`} /></Row>;
  };
  const choice = (key: string, value: string, options: { value: string; label: string }[], change: (v: string) => void) => {
    const label = t(`clipsFlow.coordinate.${key}`);
    return <Row label={label}><EnumField label={label} testId={`motion-coord-${key}`} value={value} options={options} onChange={change} /></Row>;
  };
  const name = (o: MotionClip) => `${o.name} · ${format(o.at)}`;
  const choices = (list: MotionClip[]) => list.map((c, i) => ({ value: c.id, label: `${i + 1} · ${name(c)}` }));
  const interval = (o: MotionClip) => `${format(o.at)} – ${format(motionClipEnd(o))}`;
  return (
    <Dialog open onOpenChange={(on) => { if (!on && !busy) close(); }}>
      <DialogContent className="max-h-[82vh] w-[500px] max-w-[92vw] overflow-y-auto" data-testid="motion-coordination">
        <DialogTitle>{t(open.mode === 'transition' ? 'clipsFlow.coordinate.transition' : 'clipsFlow.coordinate.pair')}</DialogTitle>
        <DialogDescription>{t(open.mode === 'transition' ? 'clipsFlow.coordinate.transitionHint' : 'clipsFlow.coordinate.pairHint')}</DialogDescription>
        <InspectorQuery.Provider value="">
          {request && !stale && <div className="min-w-0">
            {request.kind !== 'transition' && <>
              {animated.length > 0 && receivers.length > 0 && choice('method', request.kind, ['handoff', 'align'].map((value) => ({ value, label: t(`clipsFlow.coordinate.${value}`) })), (v) => set(v === 'align' ? align() : handoff()))}
              {choice('partner', request.partner, (request.kind === 'align' ? animated : receivers).map((l) => ({ value: l.id, label: `${l.name} · ${l.id}` })), (partner) => {
                if (request.kind === 'handoff') set({ ...request, partner });
                else {
                  const found = animated.find((l) => l.id === partner);
                  const c = found && activeMotions(found)[0];
                  if (c) set({ ...request, partner, second: c.id, otherPoint: defaultPoint(c) });
                }
              })}
            </>}
            {request.kind === 'transition' && first && second && <>
              {choice('adjacent', first.id, adjacent.map((c, i) => ({ value: c.id, label: `${i + 1} · ${c.name} → ${active[i + 1]!.name}` })), (id) => set(transition(id)))}
              {time('start', request.at, (at) => set({ ...request, at }))}
              {time('fade', request.fade ?? automaticFade(first, second, fps), (fade) => set({ ...request, fade }), Math.min(10, first.length / first.speed / 2, second.length / second.speed / 2), 0.0001)}
              <Button size="xs" variant="ghost" disabled={request.fade === undefined} data-testid="motion-coord-reset" onClick={() => set({ ...request, fade: undefined })}>{t('clipsFlow.coordinate.auto')}</Button>
            </>}
            {request.kind === 'handoff' && <>
              {time('start', request.at, (at) => set({ ...request, at }))}
              {(['speed', 'otherSpeed'] as const).map((key) => {
                const label = t(`clipsFlow.coordinate.${key}`);
                const mirror = key === 'speed' ? 'mirror' : 'otherMirror';
                return <Row key={key} label={label}>
                  <div className="flex items-center gap-2">
                    <ScrubNumberField label={label} min={0.1} max={10} unit="×" step={0.05} commitOnBlur className="flex-1" testId={`motion-coord-${key}`} value={request[key]} onChange={(v) => set({ ...request, [key]: v })} />
                    <span className="text-xs text-fg-muted">{t('anim.clips.mirror')}</span>
                    <BooleanField label={`${label} · ${t('anim.clips.mirror')}`} value={request[mirror]} testId={`motion-coord-${mirror}`} onChange={(v) => set({ ...request, [mirror]: v })} />
                  </div>
                </Row>;
              })}
              <p className="py-1 text-xs text-fg-subtle">{t('clipsFlow.coordinate.handoffHint')}</p>
            </>}
            {request.kind === 'align' && first && second && <>
              {time('contact', request.at, (at) => set({ ...request, at }))}
              {choice('first', first.id, choices(active), (id) => {
                const c = active.find((o) => o.id === id);
                if (c) set({ ...request, first: id, point: defaultPoint(c) });
              })}
              {time('point', request.point, (point) => set({ ...request, point }), first.length * first.repeat)}
              {choice('second', second.id, choices(right), (id) => {
                const c = right.find((o) => o.id === id);
                if (c) set({ ...request, second: id, otherPoint: defaultPoint(c) });
              })}
              {time('otherPoint', request.otherPoint, (otherPoint) => set({ ...request, otherPoint }), second.length * second.repeat)}
              <p className="py-1 text-xs text-fg-subtle">{t('clipsFlow.coordinate.alignHint')}</p>
            </>}
            {!open.inside && <Row label={t('clipsFlow.coordinate.mark')}><BooleanField label={t('clipsFlow.coordinate.mark')} testId="motion-coord-mark" value={request.mark} onChange={(mark) => set({ ...request, mark })} /></Row>}
          </div>}
          {ready && <div className="space-y-1.5 rounded-md bg-well p-3 text-xs" data-testid="motion-coord-preview" aria-live="polite">
            {[ready.first, ready.second].map((item) => <div key={`${item.role.id}.${item.clip.id}`} className="min-w-0">
              <p className="truncate font-medium">{item.role.name} · {item.clip.name}</p>
              <p className="num text-fg-muted">{item.before && <>{interval(item.before)} → </>}{interval(item.clip)}</p>
            </div>)}
            <p>{t(ready.fade === undefined ? 'clipsFlow.coordinate.syncAt' : 'clipsFlow.coordinate.blendAt', { at: format(ready.contact), duration: format(ready.fade ?? 0) })}</p>
            {ready.fade !== undefined && ready.first.before && ready.second.before && <p className="text-fg-subtle">{t('clipsFlow.coordinate.priorFades', { out: format(ready.first.before.fadeOut), in: format(ready.second.before.fadeIn) })}</p>}
            {ready.first.before?.fadeOut === 0 && ready.fade !== undefined && <p className="text-warning">{t('clipsFlow.coordinate.release')}</p>}
            {request?.mark && ready.existingMarker && <p>{t('clipsFlow.coordinate.reuse')}</p>}
            {ready.conflicts.length > 0 && <div>
              <p className="text-warning">{t('clipsFlow.coordinate.mixing', { clips: ready.conflicts.join(' · ') })}</p>
              <Row label={t('clipsFlow.coordinate.mix')}><BooleanField label={t('clipsFlow.coordinate.mix')} testId="motion-coord-mix" value={mix} onChange={setMix} /></Row>
            </div>}
          </div>}
          {!ready && <p role="alert" className="text-sm text-warning" data-testid="motion-coord-error">{stale ? t('clipsFlow.coordinate.changed') : plan && 'error' in plan ? coordinationMessage(plan.error) : t('clipsFlow.coordinate.noPartner')}</p>}
        </InspectorQuery.Provider>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>{t('anim.menu.cancel')}</Button>
          <Button variant="secondary" disabled={disabled} data-testid="motion-coord-apply" onClick={() => void submit()}>
            {ready?.extendTo !== undefined ? t('clipsFlow.coordinate.extend', { end: format(ready.extendTo) }) : t('clipsFlow.coordinate.apply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
