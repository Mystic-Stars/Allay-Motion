// 建模组件的下载和删除（docs/model-editor.md 第 6 节）：右键时弹的对话框和设置页是同一份内容
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { useTranslation } from 'react-i18next';
import type { ModelToolAction } from '../../../shared/model-tool';
import { askConfirm } from '../project/confirm';
import { formatBytes } from '../resources/DownloadProgress';
import { SettingsPageHeader } from '../settings/layout';
import { actModelTool, editInModelTool, useModelTool } from './modelTool';

function ModelToolPanel() {
  const { t } = useTranslation();
  const s = useModelTool((m) => m.state);
  if (!s) return null;
  const { name } = s;
  const act = (action: ModelToolAction) => () => void actModelTool(action);
  const remove = async () => {
    if (await askConfirm({ title: t('anim.modelTool.removeTitle', { name }), body: t('anim.modelTool.removeBody'), confirm: t('anim.modelTool.remove') })) await actModelTool('remove');
  };
  const facts: [string, string][] = [
    [t('anim.modelTool.source'), s.url],
    [t('anim.modelTool.size'), formatBytes(s.size)],
    [t('anim.modelTool.license'), `${s.license} · ${t('anim.modelTool.licenseNote')}`],
  ];
  return (
    <div className="flex flex-col gap-3 text-xs leading-snug text-fg-muted" data-testid="model-tool" data-status={s.status}>
      <p className="text-sm font-semibold text-foreground">{name} {s.version}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-fg-subtle">{label}</dt>
            <dd className="break-all select-text">{value}</dd>
          </div>
        ))}
      </dl>
      <p>{t('anim.modelTool.notice', { publisher: s.publisher, homepage: s.homepage })}</p>
      <p>{t('anim.modelTool.isolated')}</p>
      {s.error && <p role="alert" className="text-danger" data-testid="model-tool-error">{t(`anim.modelTool.errors.${s.error}`)}</p>}
      <div className="flex items-center justify-between gap-3 border-t border-divider pt-3">
        {s.status === 'downloading' ? (
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="num">{t('anim.modelTool.progress', { received: formatBytes(s.received), total: formatBytes(s.size) })}</span>
            <div role="progressbar" aria-label={t('anim.modelTool.download')} aria-valuemin={0} aria-valuemax={s.size} aria-valuenow={s.received} className="h-1 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full bg-primary" style={{ width: `${(s.received / s.size) * 100}%` }} />
            </div>
          </div>
        ) : (
          <span role="status">{t(s.status === 'downloaded' ? 'anim.modelTool.downloaded' : 'anim.modelTool.notDownloaded')}</span>
        )}
        {s.status === 'downloading' && <Button variant="secondary" data-testid="model-tool-cancel" onClick={act('cancel')}>{t('anim.modelTool.cancel')}</Button>}
        {s.status === 'absent' && <Button data-testid="model-tool-download" onClick={act('download')}>{t('anim.modelTool.download')}</Button>}
        {s.status === 'downloaded' && <Button variant="secondary" data-testid="model-tool-remove" onClick={() => void remove()}>{t('anim.modelTool.remove')}</Button>}
      </div>
    </div>
  );
}

export function ModelToolPage() {
  const { t } = useTranslation();
  const name = useModelTool((m) => m.state?.name ?? '');
  return (
    <div className="flex flex-col">
      <SettingsPageHeader title={t('anim.modelTool.title')} description={t('anim.modelTool.intro', { name })} />
      <ModelToolPanel />
    </div>
  );
}

export function ModelToolDialog({ onClose }: { onClose(): void }) {
  const { t } = useTranslation();
  const { state, target } = useModelTool();
  if (!state) return null;
  const { name } = state;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[480px]" data-testid="model-tool-dialog">
        <DialogTitle>{t('anim.modelTool.edit', { name })}</DialogTitle>
        <p className="mb-3 text-xs leading-snug text-fg-muted">{t('anim.modelTool.intro', { name })}</p>
        <ModelToolPanel />
        <DialogFooter>
          <Button variant="secondary" size="lg" onClick={onClose}>{t('common.close')}</Button>
          <Button
            size="lg"
            data-testid="model-tool-open"
            disabled={!target || state.status !== 'downloaded'}
            onClick={() => {
              onClose();
              if (target) void editInModelTool(target.layer, target.model);
            }}
          >
            {t('anim.modelTool.open')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
