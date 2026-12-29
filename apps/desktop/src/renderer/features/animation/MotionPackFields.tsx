import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { BooleanField, EnumField } from '@allay/ui/editor';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyMotionPack, fitsMotionPack, makeMotionPack, packTargets } from '../../../shared/animation/motion-transfer';
import { takesMotions, type MotionRole } from '../../../shared/animation/motion-clips';
import { PACK_AIMS, type MotionBindings, type MotionPack } from '../../../shared/motion-pack';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { notify } from '../../stores/noticeStore';
import { withOrigin } from '../../stores/projectStore';
import { Row } from './InspectorFields';
import { editTime } from './composition';
import { easeEval } from './easeEval';
import { writeMotion } from './motionActions';
import { currentAnimation } from './source';
import { useAnimationUi } from './uiState';

export function MotionPackFields({ doc, role }: { doc: AnimationDoc; role: MotionRole }) {
  const { t } = useTranslation();
  const [pack, setPack] = useState<MotionPack | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async () => {
    if (busy) return;
    setBusy(true);
    const result = await window.allay.motions.importPack().catch(() => null);
    setBusy(false);
    if (result && 'canceled' in result) return;
    if (!result?.ok) notify('error', t(`anim.motions.errors.${result?.error ?? 'unreadable'}`));
    else if (currentAnimation()?.doc === doc) setPack(result.pack);
    else notify('error', t('clipsFlow.changed'));
  };
  const save = async () => {
    if (busy) return;
    const pack = makeMotionPack(doc, role.id);
    if (!pack) {
      notify('error', t('clipsFlow.errors.binding'));
      return;
    }
    setBusy(true);
    const result = await window.allay.motions.exportPack(pack).catch(() => null);
    setBusy(false);
    if (result && 'canceled' in result) return;
    if (!result?.ok) notify('error', t(`anim.motions.errors.${result?.error ?? 'write-failed'}`));
    else notify('info', t('clipsFlow.exported', { count: pack.clips.length }));
  };
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5 py-1" aria-busy={busy}>
        <Button size="sm" variant="secondary" title={t('clipsFlow.packHint')} disabled={busy} data-testid="motion-pack-open" onClick={() => void read()}>{t('clipsFlow.import')}</Button>
        <Button size="sm" variant="secondary" title={t('clipsFlow.packHint')} disabled={busy || !role.motionClips} data-testid="motion-pack-save" onClick={() => void save()}>{t('clipsFlow.export')}</Button>
      </div>
      {pack && <PackDialog doc={doc} pack={pack} role={role} close={() => setPack(null)} />}
    </>
  );
}

function PackDialog({ doc, role, pack, close }: { doc: AnimationDoc; role: MotionRole; pack: MotionPack; close(): void }) {
  const { t } = useTranslation();
  const [items, setItems] = useState(false);
  const [aims, setAims] = useState<NonNullable<MotionBindings['aims']>>({});
  const [mounts, setMounts] = useState<(string | null)[]>(() => (pack.mounts ?? []).map(() => null));
  const targets = (mount: boolean) => [
    { value: '', label: t('clipsFlow.skip') },
    ...packTargets(doc, role.id, mount).map((l) => ({ value: l.id, label: l.name })),
  ];
  const ok = fitsMotionPack(role, pack);
  const choices = targets(false);
  const parts = targets(true);
  const submit = () => {
    const at = editTime();
    const done = withOrigin({ labelKey: 'clipsFlow.import', source: 'command' }, () => writeMotion(role.id,
      (source) => applyMotionPack(source, role.id, pack, at, { items, aims, mounts }, easeEval), true));
    if (done) {
      useAnimationUi.getState().setView('clips');
      close();
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="max-h-[80vh] w-[460px] overflow-y-auto" data-testid="motion-pack-bindings">
        <DialogTitle>{t('clipsFlow.import')}</DialogTitle>
        <DialogDescription>{t('clipsFlow.packPreview', { count: pack.clips.length, from: pack.name, to: role.name })}</DialogDescription>
        <p className="max-h-24 overflow-y-auto text-xs text-fg-muted">{pack.clips.map((o) => o.name).join(' · ')}</p>
        {!ok && <p role="alert" className="text-sm text-danger">{t('clipsFlow.errors.target')}</p>}
        {ok && (pack.items || pack.aims || pack.mounts) && <div>
          <p className="pb-2 text-xs text-fg-subtle">{t('clipsFlow.bindHint')}</p>
          {pack.items && <Row label={t('clipsFlow.items')}>
            <BooleanField value={items} label={t('clipsFlow.items')} onChange={setItems} />
            <p className="break-all text-xs text-fg-muted">{Object.values(pack.items).join(' · ')}</p>
          </Row>}
          {PACK_AIMS.map((key) => {
            const original = pack.aims?.[key];
            if (!original) return null;
            const label = key === 'gaze' ? t('clipsFlow.gaze') : t(`anim.limbs.names.${key}`);
            return <Row key={key} label={label}>
              <EnumField label={label} value={aims[key] ?? ''} options={choices} onChange={(v) => {
                const next = { ...aims };
                if (v) next[key] = v;
                else delete next[key];
                setAims(next);
              }} />
              <p className="truncate text-xs text-fg-subtle" title={original}>{original}</p>
            </Row>;
          })}
          {pack.mounts?.map((hint, i) => {
            const label = t('clipsFlow.attach', { part: hint.name });
            return <Row key={i} label={label}>
              <EnumField label={label} value={mounts[i] ?? ''} options={parts} onChange={(v) => setMounts(mounts.map((id, j) => i === j ? v || null : id))} />
            </Row>;
          })}
        </div>}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>{t('anim.menu.cancel')}</Button>
          <Button variant="secondary" disabled={!ok || !doc.layers.some((l) => l.id === role.id && takesMotions(l))} data-testid="motion-pack-apply" onClick={submit}>{t('clipsFlow.insert')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
