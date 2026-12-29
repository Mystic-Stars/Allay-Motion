import { localize, type ParamDef } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { useEditor } from '@allay/ui/editor';
import { ArrowDown, ArrowUp, X } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_BATCH } from '../../../shared/export-queue';
import { StyleSelect } from './StyleFields';
import type { MediaAssignment } from './variants';

type Pick = { kind: 'file' | 'skin'; id: string; name: string };

/** 一次把多张头像、标志或多名角色分给不同的版本。预览顺序后才提交，任何一张失联都不部分写入。 */
export function VariantMediaDialog({ fields, targets, onClose, onApply }: {
  fields: ParamDef[]; targets: string[]; onClose(): void; onApply(def: ParamDef, items: MediaAssignment[]): void;
}) {
  const { t, i18n } = useTranslation();
  const editor = useEditor();
  const [key, setKey] = useState(fields[0]!.key);
  const [items, setItems] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const target = fields.find((f) => f.key === key);
  const canPickSkin = target?.type === 'skin' || /^skin([A-Z]|\d+)?$/.test(key);
  const full = items.length >= MAX_BATCH;
  const pick = async () => {
    setBusy(true);
    setError('');
    try {
      const files = await window.allay.channelStyles.pickImages();
      if (!files) return;
      if (files.length + items.length > MAX_BATCH) {
        setError(t('styleFlow.mediaLimit', { max: MAX_BATCH }));
        return;
      }
      setItems([...items, ...files.map((f) => ({ kind: 'file' as const, id: f.ref, name: f.name }))]);
    } catch {
      setError(t('styleFlow.mediaError', { max: MAX_BATCH }));
    } finally {
      setBusy(false);
    }
  };
  const move = (from: number, to: number) => {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    setItems(next);
  };
  const drop = (pos: number) => {
    setItems(items.filter((_, i) => pos !== i));
    setError('');
  };
  const apply = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      const assignments: MediaAssignment[] = [];
      for (const item of items) {
        const value = target.type === 'skin' ? item.id : item.kind === 'file' ? `file:${item.id}` : await window.allay.channelStyles.skinTexture(item.id);
        if (!value) throw new Error('skin unavailable');
        assignments.push({ name: item.name, value });
      }
      onApply(target, assignments);
    } catch {
      setError(t('styleFlow.skinMissing'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="w-[740px]" closeLabel={t('common.close')} data-testid="variant-media-dialog">
        <DialogTitle>{t('styleFlow.assign')}</DialogTitle>
        <DialogDescription>{t('styleFlow.assignHint', { max: MAX_BATCH })}</DialogDescription>
        <div inert={busy} className="grid h-[320px] min-h-0 grid-cols-[260px_1fr] gap-4">
          <div className="flex min-h-0 flex-col gap-2">
            <StyleSelect label={t('styleFlow.target')} testId="variant-media-target" value={key}
              options={fields.map((def) => ({ value: def.key, label: localize(def.label, i18n.language) }))}
              onChange={(next) => { setKey(next); setItems([]); setError(''); }} />
            {target?.type === 'texture' && <Button variant="secondary" disabled={full} onClick={() => void pick()} data-testid="variant-pick-images">{t('styleFlow.pickImages')}</Button>}
            {canPickSkin && (
              <>
                <Input value={query} aria-label={t('styleFlow.findSkin')} placeholder={t('styleFlow.findSkin')} onChange={(e) => setQuery(e.currentTarget.value)} />
                <div className="min-h-0 flex-1 overflow-y-auto rounded-lg bg-well p-1">
                  {!editor.skins?.library.length && <p className="p-2 text-xs text-fg-muted">{t('styleFlow.noSkins')}</p>}
                  {editor.skins?.library.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase())).map((skin) => {
                    const pos = items.findIndex((item) => item.id === skin.id);
                    return (
                      <button key={skin.id} type="button" aria-pressed={pos >= 0} disabled={full && pos < 0} title={skin.name}
                        className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-control disabled:opacity-45 aria-pressed:text-primary-text"
                        onClick={() => pos >= 0 ? drop(pos) : setItems([...items, { kind: 'skin', id: skin.id, name: skin.name }])}>
                        <span className="w-5 num">{pos >= 0 ? pos + 1 : ''}</span>
                        <span className="truncate">{skin.name}</span>
                      </button>
                    );
                  })}
                </div>
                {editor.skins?.importSkin && <Button variant="secondary" onClick={() => void editor.skins?.importSkin?.()}>{t('editor.skin.import')}</Button>}
              </>
            )}
          </div>
          <ol className="min-h-0 overflow-y-auto rounded-lg bg-well p-2">
            {items.length === 0 && <li className="text-xs text-fg-muted">{t('styleFlow.arrange')}</li>}
            {items.map((item, n) => (
              <li key={item.id} className="flex min-w-0 items-center gap-1.5 py-1" data-testid="variant-media-row">
                <span className="num text-fg-subtle">{n + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate" title={item.name}>{item.name}</p>
                  <p className="truncate text-xs text-fg-muted">{targets[n] ?? t('styleFlow.newRow')}</p>
                </div>
                <Button variant="ghost" size="icon-sm" disabled={n === 0} onClick={() => move(n, n - 1)} aria-label={t('styleFlow.moveUp', { n: n + 1 })}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-sm" disabled={n + 1 === items.length} onClick={() => move(n, n + 1)} aria-label={t('styleFlow.moveDown', { n: n + 1 })}><ArrowDown /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => drop(n)} aria-label={t('styleFlow.clear', { label: item.name })}><X /></Button>
              </li>
            ))}
          </ol>
        </div>
        <DialogFooter>
          <p className="mr-auto text-xs text-danger" role="alert">{error}</p>
          <Button variant="secondary" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="secondary" disabled={busy || !target || !items.length} onClick={() => void apply()} data-testid="variant-assign-media">{t('styleFlow.confirmMedia', { n: items.length })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
