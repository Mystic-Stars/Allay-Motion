import { afterEach, describe, expect, it, vi } from 'vitest';
import gateway from '../../apps/activation/src/gateway';
import { ACTIVATION_API, SITE_ORIGIN } from '../../apps/desktop/src/shared/supporter-links';

const env = { UPSTREAM_ORIGIN: 'https://upstream.invalid', UPSTREAM_TOKEN: 'a'.repeat(64) };
const make = (path: string, headers: Record<string, string> = {}) =>
  new Request(ACTIVATION_API + '/api/' + path, { method: 'POST', headers, body: '{}' });

describe('T-SUP-14 迁移网关', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('仅向既定 HTTPS 主机转发，覆盖伪造的上游凭据和地址，不转发 Cookie', async () => {
    const upstream = vi.fn(async (_target: URL, _init: RequestInit) => Response.json({ status: 'ok' }));
    vi.stubGlobal('fetch', upstream);
    const result = await gateway.fetch(make('community', {
      origin: SITE_ORIGIN, cookie: 'session=test', 'cf-connecting-ip': '192.0.2.1', 'x-activation-ip': '192.0.2.3',
      'x-activation-token': 'untrusted', 'content-type': 'application/json',
    }), env);
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('no-store');
    const [url, init] = upstream.mock.calls[0]!;
    expect(url.href).toBe(env.UPSTREAM_ORIGIN + '/api/community');
    expect(init.redirect).toBe('manual');
    const headers = new Headers(init.headers);
    expect(headers.get('cookie')).toBeNull();
    expect(headers.get('x-activation-token')).toBe(env.UPSTREAM_TOKEN);
    expect(headers.get('x-activation-ip')).toBe('192.0.2.1');
    expect(headers.get('origin')).toBe(SITE_ORIGIN);
  });

  it('拒绝浏览器管理、非法来源和查询串，不允许回退至原台账', async () => {
    const upstream = vi.fn(async () => Response.redirect('https://other.invalid'));
    vi.stubGlobal('fetch', upstream);
    expect((await gateway.fetch(make('manage', { origin: SITE_ORIGIN }), env)).status).toBe(403);
    expect((await gateway.fetch(make('activate', { origin: SITE_ORIGIN + '.invalid' }), env)).status).toBe(403);
    expect((await gateway.fetch(make('community?key=abc'), env)).status).toBe(404);
    expect((await gateway.fetch(make('activate'), { ...env, UPSTREAM_ORIGIN: 'http://upstream.invalid' })).status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
    expect((await gateway.fetch(make('manage'), env)).status).toBe(503);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});
