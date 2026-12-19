import type { ParamValue, PlayerSkin } from '@allay/template-sdk';
import { linesOf } from '../../_lib/src/gui-kit';

// 规划 2.4 的蓝、绿、红、黄。正文里的十六进制色可以覆盖每一位。
export const TEAM_COLORS = ['#54AEFF', '#73D582', '#EF5867', '#FFCF57'] as const;

export interface Member {
  name: string;
  color: string;
  slot: number;
  health: number;
}

export function parsePlayers(value: ParamValue | undefined): Member[] {
  return linesOf(value, TEAM_COLORS.length).map((line, i) => {
    const [name = '', color = '', source = '', percent = ''] =
      line.split(/[,，|｜\t]/, 4).map(part => part.trim());
    // 第三列只引用四个已声明的参数槽。文件路径、网络地址和皮肤库哈希不能直接从文字列读取。
    const slot = /^(?:avatar)?[1-4]$/.test(source) ? Number(source.slice(-1)) : i + 1;
    const hp = Number(percent.replace(/[%％]$/, ''));
    return {
      name: Array.from(name).slice(0, 48).join(''),
      color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : TEAM_COLORS[i]!,
      slot,
      health: percent && Number.isFinite(hp) ? Math.max(0, Math.min(1, hp / 100)) : 1,
    };
  });
}

/** 玩家头颅使用与皮肤选择器一致的输入。粗手臂默认皮肤按公开接口传 null。 */
export function skinOf(value: ParamValue | undefined): PlayerSkin {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const model = value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && typeof value.id === 'string' && /^[0-9a-f]{64}$/.test(value.id)) {
    return { source: 'user', id: value.id, model };
  }
  return value.source === 'default' && model === 'slim' ? { source: 'default', model } : null;
}

export function joinMessage(pattern: string, name: string): string {
  // 直接拼接，避免用户名中的 $&、$1 被当作替换指令。
  return pattern.replace(/[\r\n]+/g, ' ').split('{name}').join(name).trim();
}
