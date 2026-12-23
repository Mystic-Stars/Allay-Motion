import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpdateService, checkUpdateUrl } from '../../apps/desktop/src/main/updates/service';
import { migrateSettingsFile } from '../../apps/desktop/src/shared/settings';
import { assetPattern, compareVersions, parseChecksums, resolveUpdateSource, staleDownload, versionFromTag } from '../../apps/desktop/src/shared/updates';
import { spaceCheckMacro } from '../../scripts/dist-extras';

// 自动更新的纯逻辑（docs/decisions.md“自动更新”）

describe('自动更新', () => {
  it('“自动”按时区选源：中国大陆用 GitCode，其他地区（含港澳台）用 GitHub', () => {
    expect(resolveUpdateSource('auto', 'Asia/Shanghai')).toBe('gitcode');
    expect(resolveUpdateSource('auto', 'Asia/Urumqi')).toBe('gitcode');
    expect(resolveUpdateSource('auto', 'Asia/Hong_Kong')).toBe('github');
    expect(resolveUpdateSource('auto', 'America/New_York')).toBe('github');
    expect(resolveUpdateSource('auto', undefined)).toBe('github');
    expect(resolveUpdateSource('github', 'Asia/Shanghai')).toBe('github');
    expect(resolveUpdateSource('gitcode', 'Europe/Berlin')).toBe('gitcode');
  });

  it('版本比较与标签解析', () => {
    expect(versionFromTag('v0.1.2')).toBe('0.1.2');
    expect(versionFromTag('nightly')).toBeNull();
    expect(compareVersions('0.1.2', '0.1.1')).toBeGreaterThan(0);
    expect(compareVersions('0.1.10', '0.1.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.0-beta.2')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0-beta.10', '1.0.0-beta.2')).toBeGreaterThan(0);
  });

  it('按平台和架构挑安装包', () => {
    const names = ['Allay-Motion-0.1.2-x64-setup.exe', 'Allay-Motion-0.1.2-arm64.dmg', 'Allay-Motion-0.1.2-x64.dmg', 'Allay-Motion-0.1.2-arm64-mac.zip'];
    const pick = (p: string, a: string) => names.find((n) => assetPattern(p, a)?.test(n)) ?? null;
    expect(pick('win32', 'x64')).toBe('Allay-Motion-0.1.2-x64-setup.exe');
    expect(pick('darwin', 'arm64')).toBe('Allay-Motion-0.1.2-arm64.dmg');
    expect(pick('darwin', 'x64')).toBe('Allay-Motion-0.1.2-x64.dmg');
    expect(assetPattern('linux', 'x64')).toBeNull();
  });

  it('解析 SHA256SUMS.txt', () => {
    const h = 'a'.repeat(64);
    const sums = parseChecksums(`${h}  Allay-Motion-0.1.2-x64-setup.exe\r\n${'B'.repeat(64)}  other.dmg\n\nbad line`);
    expect(sums.get('Allay-Motion-0.1.2-x64-setup.exe')).toBe(h);
    expect(sums.get('other.dmg')).toBe('b'.repeat(64));
    expect(sums.size).toBe(2);
  });

  it('只访问 GitHub、GitCode 的 https 地址', () => {
    expect(() => checkUpdateUrl('https://api.github.com/repos/x/y/releases/latest')).not.toThrow();
    expect(() => checkUpdateUrl('https://release-assets.githubusercontent.com/a')).not.toThrow();
    expect(() => checkUpdateUrl('https://file-cdn.gitcode.com/a?auth_key=1')).not.toThrow();
    expect(() => checkUpdateUrl('http://github.com/a')).toThrow();
    expect(() => checkUpdateUrl('https://github.com:8443/a')).toThrow();
    expect(() => checkUpdateUrl('https://evil.example.com/a')).toThrow();
    expect(() => checkUpdateUrl('https://github.com.evil.example/a')).toThrow();
  });

  it('启动时清理：半成品和不比当前新的安装包可以删，更新的留着', () => {
    expect(staleDownload('Allay-Motion-0.1.2-x64-setup.exe.1b2c.part', '0.1.2')).toBe(true);
    expect(staleDownload('Allay-Motion-0.1.2-x64-setup.exe', '0.1.2')).toBe(true);
    expect(staleDownload('Allay-Motion-0.1.1-arm64.dmg', '0.1.2')).toBe(true);
    expect(staleDownload('Allay-Motion-0.1.3-x64-setup.exe', '0.1.2')).toBe(false);
    expect(staleDownload('notes.txt', '0.1.2')).toBe(false);
  });

  it('安装程序的临时空间检查：变量不被转义，空间不够时退出码 2', () => {
    const macro = spaceCheckMacro();
    expect(macro).toContain('${GetRoot} "$TEMP" $R9');
    expect(macro).toContain('${If} $R8 < 1024');
    expect(macro).toContain('（$R9）只剩 $R8 MB');
    expect(macro).not.toContain('$$R');
    expect(macro).toContain('SetErrorLevel 2');
  });

  it('旧设置文件没有 updates 时用默认值，坏掉的字段各自兜底', () => {
    expect(migrateSettingsFile({ formatVersion: 1 })?.ui.updates).toEqual({ mode: 'auto', source: 'auto', skipVersion: null });
    expect(migrateSettingsFile({ formatVersion: 1, ui: { updates: { mode: 'off', source: 'nope', skipVersion: 3 } } })?.ui.updates).toEqual({ mode: 'off', source: 'auto', skipVersion: null });
  });
});

// 检查更新时的选源回退：用假的 fetch 模拟两个源的答复，不联网
describe('自动更新：首选源回退', () => {
  const GITHUB_API = 'https://api.github.com/repos/Mystic-Stars/Allay-Motion/releases/latest';
  const GITCODE_API = 'https://api.gitcode.com/api/v5/repos/Mystic-Stars/Allay-Motion/releases/latest';
  const SHA = 'a'.repeat(64);

  interface FakeRelease {
    api: string;
    json: unknown;
    sumsUrl: string;
    sums: string;
  }

  /** 某个源的最新正式版：一个 Windows 安装包加 SHA256SUMS.txt */
  function release(api: string, host: string, version: string): FakeRelease {
    const exe = `Allay-Motion-${version}-x64-setup.exe`;
    const base = `https://${host}/Mystic-Stars/Allay-Motion/releases/download/v${version}`;
    return {
      api,
      json: {
        tag_name: `v${version}`,
        draft: false,
        prerelease: false,
        assets: [
          { name: exe, browser_download_url: `${base}/${exe}`, size: 100 },
          { name: 'SHA256SUMS.txt', browser_download_url: `${base}/SHA256SUMS.txt`, size: 80 },
        ],
      },
      sumsUrl: `${base}/SHA256SUMS.txt`,
      sums: `${SHA}  ${exe}\n`,
    };
  }
  const gitcode = (version: string) => release(GITCODE_API, 'gitcode.com', version);
  const github = (version: string) => release(GITHUB_API, 'github.com', version);

  /** 换掉全局 fetch：列出的 Release 照常答复，failing 里的地址模拟请求失败，其余 404。返回请求过的地址 */
  function fakeFetch(releases: FakeRelease[], failing: string[] = []): string[] {
    const routes = new Map<string, string>();
    for (const r of releases) {
      routes.set(r.api, JSON.stringify(r.json));
      routes.set(r.sumsUrl, r.sums);
    }
    const calls: string[] = [];
    vi.stubGlobal('fetch', (input: URL | string) => {
      const url = String(input);
      calls.push(url);
      if (failing.includes(url)) return Promise.reject(new TypeError('fetch failed'));
      const body = routes.get(url);
      return Promise.resolve(body === undefined ? new Response('', { status: 404 }) : new Response(body, { status: 200 }));
    });
    return calls;
  }

  function service(source: 'auto' | 'github' | 'gitcode'): UpdateService {
    const noop = () => undefined;
    return new UpdateService({
      currentVersion: '0.3.0',
      packaged: false,
      downloadDir: 'unused',
      platform: 'win32',
      arch: 'x64',
      timeZone: 'Asia/Shanghai',
      prefs: () => ({ mode: 'notify', source, skipVersion: null }),
      log: { file: null, debug: noop, info: noop, warn: noop, error: noop },
      onChanged: noop,
      quit: noop,
      confirmQuit: () => Promise.resolve(true),
      quitAbandoned: noop,
      openPath: () => Promise.resolve(''),
      tempDir: 'unused',
      fallbackTempDir: null,
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('首选的 GitCode 比本机旧时改问 GitHub，拿到 GitHub 的新版本', async () => {
    const calls = fakeFetch([gitcode('0.1.1'), github('0.4.0')]);
    const s = await service('auto').check(true);
    expect(s.status).toBe('available');
    expect(s.latest).toMatchObject({ version: '0.4.0', source: 'github' });
    expect(calls[0]).toBe(GITCODE_API);
    expect(calls).toContain(GITHUB_API);
  });

  it('首选源请求失败时改问另一个源', async () => {
    fakeFetch([github('0.4.0')], [GITCODE_API]);
    const s = await service('auto').check(true);
    expect(s.status).toBe('available');
    expect(s.latest).toMatchObject({ version: '0.4.0', source: 'github' });
  });

  it('首选源已有新版本时不再问另一个源', async () => {
    const calls = fakeFetch([gitcode('0.4.0'), github('0.4.0')]);
    const s = await service('auto').check(true);
    expect(s.status).toBe('available');
    expect(s.latest?.source).toBe('gitcode');
    expect(calls).not.toContain(GITHUB_API);
  });

  it('两个源都不比本机新时报已是最新，记较新的那个', async () => {
    fakeFetch([gitcode('0.1.1'), github('0.3.0')]);
    const s = await service('gitcode').check(true);
    expect(s.status).toBe('up-to-date');
    expect(s.latest).toMatchObject({ version: '0.3.0', source: 'github' });
  });

  it('GitHub 首选且已是最新时不请求 GitCode', async () => {
    const gh = github('0.3.0');
    const calls = fakeFetch([gh, gitcode('0.3.0')]);
    const s = await service('github').check(true);
    expect(s.status).toBe('up-to-date');
    expect(s.latest).toMatchObject({ version: '0.3.0', source: 'github' });
    // 只有一次 Release 查询（另一次是同一个 Release 的 SHA256SUMS.txt），没有任何到 GitCode 的请求
    expect(calls).toEqual([GITHUB_API, gh.sumsUrl]);
  });

  it('GitHub 首选但请求失败时改问 GitCode', async () => {
    fakeFetch([gitcode('0.4.0')], [GITHUB_API]);
    const s = await service('github').check(true);
    expect(s.status).toBe('available');
    expect(s.latest).toMatchObject({ version: '0.4.0', source: 'gitcode' });
  });

  it('首选源比本机旧、另一个源失败时用首选源的结果，不报错', async () => {
    fakeFetch([gitcode('0.1.1')], [GITHUB_API]);
    const s = await service('gitcode').check(true);
    expect(s.status).toBe('up-to-date');
    expect(s.error).toBeNull();
    expect(s.latest).toMatchObject({ version: '0.1.1', source: 'gitcode' });
  });

  it('两个源都失败时报错', async () => {
    fakeFetch([], [GITCODE_API, GITHUB_API]);
    const s = await service('auto').check(true);
    expect(s.status).toBe('error');
    expect(s.error).toBe('network');
  });
});
