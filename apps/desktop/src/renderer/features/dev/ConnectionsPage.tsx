// 设置里的“AI 与外部连接”一页（docs/06-ui-design.md 6.11）：主进程本地服务的启停、复制配置和授权。
// 不需要开发模式；启动、复制配置、读写动画各自由主进程弹系统对话框确认。没有带服务的构建没有这一页（core.tsx）。
import { Button } from '@allay/ui/components/button';
import { Switch } from '@allay/ui/components/switch';
import { useTranslation } from 'react-i18next';
import type { ServiceAction } from '../../../shared/local-services';
import { useUiStore } from '../../stores/uiStore';
import { SettingsPageHeader, SettingsRow, SettingsSection } from '../settings/layout';
import { useLocalServices } from './localServices';

export function ConnectionsPage() {
  const { t, i18n } = useTranslation();
  const services = useLocalServices();
  const showActivity = useUiStore((s) => s.settings.showAgentActivity);
  return (
    <div className="flex flex-col">
      <SettingsPageHeader title={t('connections.title')} description={t('connections.description')} />
      {services.map(({ id, messages, status }) => {
        const text = messages[i18n.language === 'zh-CN' ? 'zh-CN' : 'en'];
        const button = (action: ServiceAction) => (
          <Button variant="secondary" data-testid={`service-${id}-${action}`} onClick={() => void window.allay.host.serviceAction(id, action)}>
            {text[action]}
          </Button>
        );
        return (
          <SettingsSection key={id} title={text.title} description={text.detail} testId={`service-${id}`}>
            <SettingsRow label={<span role="status" data-testid={`service-${id}-status`}>{text[status]}</span>}>
              {status === 'listening' && button('copy')}
              {(status === 'connected' || status === 'blocked') && button('grant')}
              {status === 'editing' && button('revoke')}
              {['connected', 'editing', 'blocked'].includes(status) && button('disconnect')}
              {status === 'off' || status === 'failed' ? button('start') : button('stop')}
            </SettingsRow>
          </SettingsSection>
        );
      })}
      <SettingsSection>
        <SettingsRow label={t('agentTrace.show')} hint={t('agentTrace.hint')} htmlFor="settings-agent-activity">
          <Switch id="settings-agent-activity" data-testid="settings-agent-activity" checked={showActivity}
            onCheckedChange={(value) => useUiStore.getState().update({ showAgentActivity: value })} />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title={t('connections.stepsTitle')}>
        <ol className="flex max-w-[60ch] list-decimal flex-col gap-1 pl-4 text-xs leading-snug text-fg-muted">
          <li>{t('connections.step1')}</li>
          <li>{t('connections.step2')}</li>
          <li>{t('connections.step3')}</li>
          <li>{t('connections.step4')}</li>
        </ol>
      </SettingsSection>
    </div>
  );
}
