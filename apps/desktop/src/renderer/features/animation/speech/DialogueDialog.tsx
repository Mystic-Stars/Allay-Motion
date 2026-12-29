// 对白和音频使用主时间轴。所有草稿在面板内，只有明确点应用才提交一次撤销记录。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { FileText, Subtitles, Waveform } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AnimationDoc } from '../../../../shared/animation/schema';
import { notify } from '../../../stores/noticeStore';
import { useProjectStore } from '../../../stores/projectStore';
import { useAnimationUi } from '../uiState';
import { commitSpeechEdit, type ApplySpeech } from './actions';
import { CaptionEditor } from './CaptionEditor';
import { CaptionImport } from './CaptionImport';
import { useCaptionGuard, type CaptionGuard } from './captionDraft';
import { LipPanel } from './LipPanel';
import { useVoiceSelection } from './voiceSelection';

const pages = [['import', FileText], ['captions', Subtitles], ['lip', Waveform]] as const;
type Page = (typeof pages)[number][0];

function DialogueBody({ doc, guard, onClose }: { doc: AnimationDoc; guard: CaptionGuard; onClose(): void }) {
  const { t } = useTranslation();
  const revision = useProjectStore((s) => s.revision);
  const voice = useVoiceSelection(doc);
  const [selected, select] = useState(() => {
    const ui = useAnimationUi.getState();
    return doc.layers.flatMap((l) => l.type === 'text' && ui.layers.includes(l.id) ? [l.id] : []);
  });
  const [page, open] = useState<Page>(() => {
    const ui = useAnimationUi.getState();
    if (ui.sound || doc.layers.some((l) => l.id === ui.layer && l.type === 'player')) return 'lip';
    return selected.length || doc.layers.some((l) => l.type === 'text' && l.dialogue) ? 'captions' : 'import';
  });
  const [status, report] = useState<{ error: boolean; message: string } | null>(null);
  const apply: ApplySpeech = (kind, result) => {
    const error = commitSpeechEdit(revision, kind, result);
    if (error || 'error' in result) {
      report({ error: true, message: t(`speechFlow.errors.${error ?? 'invalid'}`) });
      return false;
    }
    const message = t('speechFlow.saved', { action: t(`speechFlow.history.${kind}`) });
    if (kind === 'sync') {
      onClose();
      notify('info', message);
      return true;
    }
    select(result.ids);
    open('captions');
    report({ error: false, message });
    return true;
  };
  const props = { doc, selected, apply, guard };
  return (
    <>
      <div className="flex flex-wrap gap-1">
        {pages.map(([id, Icon]) => (
          <Button key={id} size="sm" variant={id === page ? 'secondary' : 'ghost'} aria-pressed={id === page}
            data-testid={'dialogue-page-' + id} onClick={() => {
              if (id !== page) guard.leave(() => { open(id); report(null); });
            }}>
            <Icon />{t(`speechFlow.pages.${id}`)}
          </Button>
        ))}
      </div>
      <div className="min-h-0 overflow-y-auto px-1 py-1">
        {page === 'import' && <CaptionImport {...props} voice={voice} />}
        {page === 'captions' && <CaptionEditor {...props} revision={revision} select={select} />}
        {page === 'lip' && <LipPanel {...props} voice={voice} />}
      </div>
      <DialogFooter className="items-center">
        <span className={status?.error ? 'mr-auto text-danger' : 'mr-auto text-fg-muted'} role={status?.error ? 'alert' : 'status'}>{status?.message}</span>
        <Button variant="secondary" data-testid="dialogue-close" onClick={() => guard.leave(onClose)}>{t('speechFlow.close')}</Button>
      </DialogFooter>
    </>
  );
}

export function DialogueDialog({ onClose }: { onClose(): void }) {
  const { t } = useTranslation();
  const template = useProjectStore((s) => s.template);
  const animation = template?.animation;
  const guard = useCaptionGuard();
  return (
    <Dialog open onOpenChange={(open) => !open && guard.leave(onClose)}>
      <DialogContent closeLabel={t('speechFlow.close')} className="w-[820px] gap-3" data-testid="dialogue-dialog"
        onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
        <DialogTitle>{t('speechFlow.title')}</DialogTitle>
        <DialogDescription>{t('speechFlow.description')}</DialogDescription>
        {animation && !animation.doc.cover && !animation.issues.length ?
          <DialogueBody key={template.ref.id} doc={animation.doc} guard={guard} onClose={onClose} /> :
          <p role="alert" className="text-warning">{t('speechFlow.errors.stale')}</p>}
      </DialogContent>
    </Dialog>
  );
}
