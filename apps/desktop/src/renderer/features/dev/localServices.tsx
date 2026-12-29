// 本地服务在界面上的状态：设置“AI 与外部连接”页列出全部；状态栏在外部客户端能读写当前动画时一直显示，旁边就能撤销。
// 主程序不认识具体的服务，文字都来自服务自带的双语说明。
import { ICON, ICON_WEIGHT } from '@allay/ui/lib/icons';
import { PlugsConnected } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ServicesSchema, type ServiceInfo } from '../../../shared/local-services';
import { useUiStore } from '../../stores/uiStore';
import { AgentActivity } from './AgentActivity';

export function useLocalServices(): ServiceInfo[] {
  const [services, setServices] = useState<ServiceInfo[]>([]);
  useEffect(() => {
    let revision = 0;
    const refresh = () => {
      const request = ++revision;
      void window.allay.host.services().then((result) => {
        const parsed = ServicesSchema.safeParse(result);
        if (request === revision && parsed.success) setServices(parsed.data);
      });
    };
    const unsubscribe = window.allay.host.onServicesChanged(refresh);
    refresh();
    return () => {
      revision++;
      unsubscribe();
    };
  }, []);
  return services;
}

export function LocalServiceIndicator() {
  const { i18n } = useTranslation();
  const services = useLocalServices();
  const showActivity = useUiStore((s) => s.settings.showAgentActivity);
  const indicators = services.filter((s) => s.status === 'editing').map(({ id, messages }) => {
    const text = messages[i18n.language === 'zh-CN' ? 'zh-CN' : 'en'];
    return (
      <span key={id} data-agent-target="station" className="flex shrink-0 items-center gap-1.5 text-primary-text" data-testid={`status-service-${id}`}>
        <PlugsConnected size={ICON.sm - 1} weight={ICON_WEIGHT.active} />
        <span role="status">{text.editing}</span>
        <button type="button" className="underline underline-offset-2 hover:text-foreground" data-testid={`status-service-${id}-revoke`} onClick={() => void window.allay.host.serviceAction(id, 'revoke')}>
          {text.revoke}
        </button>
      </span>
    );
  });
  return (
    <>
      {indicators}
      {showActivity && <AgentActivity />}
    </>
  );
}
