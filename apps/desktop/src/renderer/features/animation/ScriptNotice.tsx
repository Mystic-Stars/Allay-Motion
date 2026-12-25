// 预览上方的一条提示（docs/animation-editor.md 15.5、15.6）：带来的脚本还没同意运行，或者脚本现在跑不起来。
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { FileJs, Play, WarningCircle } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useScriptStatus } from '../preview/previewScript';
import { allowScript, useScriptConsent } from './scriptTrust';
import { openScript } from './ScriptMark';
import { useAnimationUi } from './uiState';

export function ScriptNotice() {
  const { t } = useTranslation();
  const waiting = useScriptConsent((s) => s.waiting !== null);
  const issue = useScriptStatus((s) => s.issue);
  const shown = useAnimationUi((s) => s.codeOpen && s.codeTab === 'script');
  if (!waiting && !issue) return null;
  const show = !shown && (
    <Button variant="ghost" size="sm" onClick={openScript} data-testid="script-show">
      {t('anim.script.show')}
    </Button>
  );
  return (
    <div className="pointer-events-none absolute inset-x-2 top-12 z-20 flex justify-center">
      <div role={waiting ? 'status' : 'alert'} data-testid="script-notice" data-kind={waiting ? 'waiting' : 'issue'} className="pointer-events-auto flex max-w-full items-center gap-2 rounded-lg bg-surface-2 py-1.5 pr-1.5 pl-3 text-sm shadow-float">
        {waiting ? <FileJs size={ICON.md} className="shrink-0 text-fg-subtle" /> : <WarningCircle size={ICON.md} className="shrink-0 text-danger" />}
        <span className="line-clamp-2 min-w-0 break-words">
          {waiting ? t('anim.script.waiting') : issue!.line ? t('anim.script.issueAt', { line: issue!.line, message: issue!.message }) : t('anim.script.issue', { message: issue!.message })}
        </span>
        {show}
        {waiting && (
          <Button size="sm" onClick={allowScript} data-testid="script-allow">
            <Play size={ICON.sm} />
            {t('anim.script.allow')}
          </Button>
        )}
      </div>
    </div>
  );
}
