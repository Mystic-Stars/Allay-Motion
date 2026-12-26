import type { TFunction } from 'i18next';
import type { SupporterBadgeStyle } from '../../../shared/settings';
import type { SupporterState } from '../../../shared/supporters';

// 仅从主进程已验签的身份生成选项。补发可能改变资格顺序，帧号按数值排序、去重。
export function supporterBadges(grants: SupporterState['grants'], preferred: SupporterBadgeStyle) {
  const choices: SupporterBadgeStyle[] = [];
  if (grants.length) choices.push('pro');
  for (const role of ['supporter', 'creator', 'gift'] as const) {
    if (grants.some((g) => g.roles.includes(role))) choices.push(role);
  }
  const frames = new Set(grants.flatMap((g) => g.frame === undefined ? [] : [g.frame]));
  choices.push(...[...frames].sort((a, b) => a - b));
  return { choices, selected: choices.includes(preferred) ? preferred : choices[0] };
}

export const frameDigits = (frame: number) => String(frame).padStart(4, '0');

export function badgeLabel(t: TFunction, style: SupporterBadgeStyle): string {
  return typeof style === 'number' ? '#' + frameDigits(style) : t(`support.badges.${style}`);
}
