import desktopPackage from '../../../desktop/package.json';
import { GITCODE_URL, REPO_URL } from './links';

export const VERSION = desktopPackage.version;
export const PLATFORMS = ['windows', 'apple', 'intel'] as const;
export type Platform = (typeof PLATFORMS)[number];
export type Source = 'GitHub' | 'GitCode';

const suffix = { windows: 'x64-setup.exe', apple: 'arm64.dmg', intel: 'x64.dmg' };

export function installerUrl(source: Source, platform: Platform): string {
  const repo = source === 'GitHub' ? REPO_URL : GITCODE_URL;
  return `${repo}/releases/download/v${VERSION}/Allay-Motion-${VERSION}-${suffix[platform]}`;
}

interface BrowserInfo {
  platform: string;
  userAgent: string;
  maxTouchPoints: number;
  userAgentData?: {
    platform: string;
    mobile?: boolean;
    getHighEntropyValues?(hints: string[]): Promise<{ architecture?: string; bitness?: string }>;
  };
}

/** 只读浏览器提供的系统信息。MacIntel 和 UA 里的 Intel Mac OS X 在 Apple 芯片上也会出现。 */
export async function detectPlatform(browser: BrowserInfo): Promise<Platform | null> {
  const { userAgent: ua, userAgentData: hints } = browser;
  const os = hints?.platform || browser.platform;
  if (hints?.mobile || /Android|iPhone|iPad|iPod|Windows Phone/i.test(ua)) return null;
  const windows = /^Win/i.test(os) || (!os && /Windows NT/i.test(ua));
  const mac = /^Mac/i.test(os) || (!os && /Macintosh/i.test(ua));
  if (!windows && !mac) return null;
  // iPad 的桌面模式会自称 MacIntel。真实的 macOS 客户端提示可直接给出架构。
  if (mac && !hints?.platform && browser.maxTouchPoints > 1) return null;

  if (hints?.getHighEntropyValues) {
    try {
      const { architecture, bitness } = await hints.getHighEntropyValues(['architecture', 'bitness']);
      if (bitness === '32') return null;
      if (architecture === 'arm' || architecture === 'arm64') return mac ? 'apple' : null;
      if (architecture === 'x86' || architecture === 'x64') return windows ? 'windows' : 'intel';
      if (architecture) return null;
    } catch {
      // 浏览器可以拒绝提供架构，继续看明确的标记。
    }
  }
  if (/arm64|aarch64/i.test(`${os} ${ua}`)) return mac ? 'apple' : null;
  if (windows) return /Windows NT [^;)]*(?:; (?:Win32|x86)\b)/i.test(ua) ? null : 'windows';
  return /x86_64|x64/i.test(ua) ? 'intel' : null;
}
