import { useTranslation } from 'react-i18next';
import { supporterGreeting } from '../../shared/supporter-greeting';
import { useSupporterStore } from './supporterStore';
import { useUiStore } from './uiStore';

export function useSupporterGreeting() {
  const { i18n } = useTranslation();
  const grants = useSupporterStore((s) => s.grants);
  return useUiStore(({ settings }) => supporterGreeting({
    supporterGreeting: settings.supporterGreeting,
    supporterName: settings.supporterName,
    supporterGreetingEnabled: settings.supporterGreetingEnabled,
    language: i18n.language === 'zh-CN' ? 'zh-CN' : 'en',
  }, grants));
}
