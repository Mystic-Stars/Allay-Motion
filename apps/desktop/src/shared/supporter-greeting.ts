import type { UiSettings } from './settings';
import type { SupporterState } from './supporters';

/** 启动画面、首页和设置预览共用。跟随系统时，调用方传入已解析的界面语言。 */
export function supporterGreeting(
  ui: Pick<UiSettings, 'supporterGreeting' | 'supporterName' | 'supporterGreetingEnabled' | 'language'>,
  grants: SupporterState['grants'],
): string {
  if (!ui.supporterGreetingEnabled || !grants.length) return '';
  const zh = ui.language === 'zh-CN';
  const name = ui.supporterName.trim() || (zh ? '创作者' : 'creator');
  // 补发凭证可能改变排列顺序，始终取已验签的最小帧号。
  const first = Math.min(...grants.map((g) => g.frame ?? Infinity));
  const frame = Number.isFinite(first) ? String(first).padStart(4, '0') : '';
  // 一次替换，昵称中的占位符和 $& 等内容原样显示。
  const custom = ui.supporterGreeting.replace(/\{name\}|\{frame\}/g, (key) => key === '{name}' ? name : frame).trim();
  if (custom) return custom;
  return (zh ? `欢迎回来，${name}` : `Welcome back, ${name}`) + (frame ? ` · #${frame}` : '');
}
