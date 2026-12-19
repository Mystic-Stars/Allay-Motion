import { useTranslation } from 'react-i18next';
import type { ShaderIssue as Issue } from '@allay/template-sdk';

/** 先说明对画面的影响，编译器返回的技术细节按需查看。 */
export function ShaderIssue({ issue }: { issue: Issue }) {
  const { t } = useTranslation();
  return (
    <div data-testid="shader-issue" data-code={issue.code} className="min-w-0 break-words text-xs text-warning">
      <p role="alert">{t(`shaders.issues.${issue.code}`)}</p>
      {issue.detail && (
        <details className="mt-1 text-fg-muted">
          <summary className="cursor-pointer">{t('shaders.issues.details')}</summary>
          <pre className="mt-1 whitespace-pre-wrap break-all text-xs">{issue.detail}</pre>
        </details>
      )}
    </div>
  );
}
