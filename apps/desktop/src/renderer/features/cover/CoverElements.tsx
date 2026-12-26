import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogTitle } from '@allay/ui/components/dialog';
import { ICON } from '@allay/ui/lib/icons';
import { Shapes } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addCoverElement, ELEMENT_IDS, type CoverElementId } from '../../../shared/animation/cover-elements';
import { DEFAULT_COVER_ID } from '../../../shared/animation/cover-layouts';
import { newAnimationDoc } from '../../../shared/animation/schema';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { editDoc } from '../animation/source';
import { useAnimationUi } from '../animation/uiState';
import { LayoutImage } from './CoverTemplates';

/** 标注属于整幅封面。一次写入所有部件，选中可带着整件标注移动的根层。 */
export function insertCoverElement(design: CoverElementId, label: (key: string) => string): boolean {
  const { template, output } = useProjectStore.getState();
  if (!template?.animation?.doc.cover || template.animation.issues.length) return false;
  let root = '';
  const ok = withOrigin({ source: 'ui', labelKey: 'cover.elements.title' }, () =>
    editDoc((doc) => { root = addCoverElement(doc, output, design, label); }));
  if (!ok) return false;
  const ui = useAnimationUi.getState();
  if (ui.inside) ui.setInside(null);
  ui.select({ layer: root, key: null });
  return true;
}

function ElementSample({ design }: { design: CoverElementId }) {
  const { t } = useTranslation();
  const output = useProjectStore((s) => s.output);
  const doc = useMemo(() => {
    const sample = newAnimationDoc(t(`cover.elements.names.${design}`), '', { blank: true, duration: 1 });
    sample.cover = { t: 0 };
    addCoverElement(sample, output, design, t);
    return sample;
  }, [design, output, t]);
  return (
    <span className="aspect-video w-full overflow-hidden rounded-lg bg-well">
      <LayoutImage id={DEFAULT_COVER_ID} width={output.width} height={output.height} doc={doc} keyId={`element-${design}`} />
    </span>
  );
}

export function CoverElementsButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const disabled = useProjectStore((s) => !s.template?.animation?.doc.cover || !!s.template.animation.issues.length);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="ghost" size="sm" className="shrink-0 text-fg-muted" data-testid="cover-elements-open"
        aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)}>
        <Shapes size={ICON.sm} />{t('cover.elements.title')}
      </Button>
      {open && <DialogContent className="w-[850px]" closeLabel={t('anim.menu.cancel')} data-testid="cover-elements-gallery"
        onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
        <DialogTitle>{t('cover.elements.title')}</DialogTitle>
        <div className="grid min-h-0 grid-cols-4 gap-x-3 gap-y-4 overflow-y-auto p-1">
          {ELEMENT_IDS.map((id) => (
            <button key={id} type="button" data-testid={`cover-element-${id}`} disabled={disabled}
              className="flex min-w-0 flex-col gap-1.5 rounded-lg text-sm text-fg-muted hover:text-foreground hover:ring-2 hover:ring-fg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              onClick={() => { if (insertCoverElement(id, t)) setOpen(false); }}>
              <ElementSample design={id} />
              <span className="w-full truncate pb-1 font-medium">{t(`cover.elements.names.${id}`)}</span>
            </button>
          ))}
        </div>
      </DialogContent>}
    </Dialog>
  );
}
