import { describe, expect, it } from 'vitest';
import { assetPattern } from '../../apps/desktop/src/shared/updates';
import { detectPlatform, installerUrl } from '../../apps/website/src/site/downloads';
import desktop from '../../apps/desktop/package.json';

const mac = { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 };
const windows = { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 };

describe('T-WEB-DOWNLOAD 官网安装包匹配', () => {
  it.each([
    ['Windows', 'x86', '64', 'windows'],
    ['Windows', 'x86', '32', null],
    ['Windows', 'arm', '64', null],
    ['macOS', 'arm', '64', 'apple'],
    ['macOS', 'x86', '64', 'intel'],
    ['Linux', 'x86', '64', null],
  ] as const)('%s %s %s 位', async (platform, architecture, bitness, expected) => {
    const userAgentData = { platform, getHighEntropyValues: async () => ({ architecture, bitness }) };
    expect(await detectPlatform({ ...(platform === 'Windows' ? windows : mac), userAgentData })).toBe(expected);
  });

  it('没有客户端提示时识别明确的架构，不把 MacIntel 当成芯片型号', async () => {
    expect(await detectPlatform(windows)).toBe('windows');
    expect(await detectPlatform(mac)).toBeNull();
    expect(await detectPlatform({ ...mac, userAgent: 'Macintosh; arm64' })).toBe('apple');
    expect(await detectPlatform({ ...mac, userAgent: 'Macintosh; x86_64' })).toBe('intel');
    const denied = { platform: 'macOS', getHighEntropyValues: async () => { throw new Error('denied'); } };
    expect(await detectPlatform({ ...mac, userAgentData: denied })).toBeNull();
  });

  it('手机和桌面模式的 iPad 留给访客选择', async () => {
    expect(await detectPlatform({ ...mac, maxTouchPoints: 5 })).toBeNull();
    expect(await detectPlatform({ ...mac, userAgent: 'iPhone; CPU iPhone OS like Mac OS X' })).toBeNull();
    expect(await detectPlatform({ ...windows, userAgentData: { platform: 'Android', mobile: true } })).toBeNull();
  });

  it.each([
    ['windows', 'win32', 'x64', 'x64-setup.exe'],
    ['apple', 'darwin', 'arm64', 'arm64.dmg'],
    ['intel', 'darwin', 'x64', 'x64.dmg'],
  ] as const)('%s 两个直链与桌面端的版本及自动更新选包规则一致', (target, platform, arch, suffix) => {
    const file = `Allay-Motion-${desktop.version}-${suffix}`;
    expect(file).toMatch(assetPattern(platform, arch)!);
    for (const source of ['GitHub', 'GitCode'] as const) {
      expect(installerUrl(source, target)).toBe(
        `https://${source.toLowerCase()}.com/Mystic-Stars/Allay-Motion/releases/download/v${desktop.version}/${file}`,
      );
    }
  });
});
