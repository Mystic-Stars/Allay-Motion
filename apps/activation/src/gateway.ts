import { SITE_ORIGIN } from '../../desktop/src/shared/supporter-links';

// 保留历史对象的类和命名空间，供迁移核对和回退。网关不读写旧台账。
export { SupporterLedger } from './worker';

interface Gateway {
  UPSTREAM_ORIGIN: string;
  UPSTREAM_TOKEN: string;
}

function fail(status: number, problem: string) {
  return Response.json({ status: problem }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request: Request, env: Gateway): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    if (url.search || !['/api/activate', '/api/community', '/api/manage'].includes(url.pathname)) return fail(404, 'not_found');
    if (origin && (origin !== SITE_ORIGIN || url.pathname === '/api/manage')) return fail(403, 'forbidden');
    if (!['POST', 'OPTIONS'].includes(request.method)) return fail(405, 'method_not_allowed');
    try {
      const target = new URL(env.UPSTREAM_ORIGIN);
      if (target.protocol !== 'https:' || target.origin !== env.UPSTREAM_ORIGIN || !/^[a-f0-9]{64}$/.test(env.UPSTREAM_TOKEN))
        return fail(503, 'unavailable');
      target.pathname = url.pathname;
      const headers = new Headers({
        'X-Activation-Token': env.UPSTREAM_TOKEN,
        'X-Activation-IP': request.headers.get('cf-connecting-ip') ?? '127.0.0.1',
      });
      // 只认边缘提供的真实来源，不让调用方指定上游、凭据、Cookie 或跳转地址。
      for (const name of ['origin', 'content-type', 'x-admin-signature']) {
        const value = request.headers.get(name);
        if (value !== null) headers.set(name, value);
      }
      const upstream = await fetch(target, { method: request.method, body: request.body, headers, redirect: 'manual' });
      if (upstream.status >= 300 && upstream.status < 400) return fail(503, 'unavailable');
      const response = new Response(upstream.body, upstream);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    } catch {
      return fail(503, 'unavailable');
    }
  },
};
