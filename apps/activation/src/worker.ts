import { SITE_ORIGIN } from '../../desktop/src/shared/supporter-links';
import { AdminEnvelope, adminMessage } from './admin-schema';
import { CommunityReply, CommunityRequest } from './community-schema';
import { decodeBase64Url, KeyIdSchema } from '../../desktop/src/shared/supporters';
import { grantKeyDigest } from './issuance';
import { ActivationRegistry, ActivationRequestSchema, type RegistryStorage } from './registry';

interface Env {
  ADMIN_PUBLIC_KEY?: string;
  ISSUER_KID: string;
  ISSUER_PRIVATE_KEY: string;
  LEDGER: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  LIMITER: { limit(input: { key: string }): Promise<{ success: boolean }> };
}

const MAX_REQUEST_BYTES = 2048;

function reply(status: number, data: object): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
  });
}

// 不能只信 Content-Length。分块传输也要在解析 JSON 前限长。
async function readBody(request: Request, max = MAX_REQUEST_BYTES): Promise<string | null> {
  if (!request.body || Number(request.headers.get('content-length')) > max) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function openRegistry(storage: RegistryStorage, env: Env): Promise<ActivationRegistry> {
  const kid = KeyIdSchema.parse(env.ISSUER_KID);
  const der = env.ISSUER_PRIVATE_KEY && decodeBase64Url(env.ISSUER_PRIVATE_KEY);
  if (!der) throw new Error('invalid signing key');
  const key = await crypto.subtle.importKey('pkcs8', der, 'Ed25519', false, ['sign']);
  return new ActivationRegistry(storage, { kid, key });
}

async function parseBody(request: Request): Promise<unknown> {
  const raw = await readBody(request);
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

// 管理请求由本地工具签名。只让通过验证的请求进入台账，不允许从浏览器跨站调用。
async function manage(request: Request, env: Env, origin: string) {
  if (!env.ADMIN_PUBLIC_KEY || request.headers.has('origin')) return reply(403, { status: 'forbidden' });
  const signature = decodeBase64Url(request.headers.get('x-admin-signature') ?? '');
  const der = decodeBase64Url(env.ADMIN_PUBLIC_KEY);
  if (!der || signature?.length !== 64) return reply(403, { status: 'forbidden' });
  const body = await readBody(request, 4 * 1024 * 1024);
  if (body === null) return reply(400, { status: 'invalid_request' });
  const key = await crypto.subtle.importKey('spki', der, 'Ed25519', false, ['verify']);
  const valid = await crypto.subtle.verify('Ed25519', key, signature, new TextEncoder().encode(adminMessage(origin, body)));
  if (!valid) return reply(403, { status: 'forbidden' });
  return env.LEDGER.getByName('supporters-v1').fetch(new Request('https://ledger.invalid/manage', { method: 'POST', body }));
}

// 同一个命名对象串行处理签发和管理事务，外部不能直接访问对象。
export class SupporterLedger {
  private registry?: Promise<ActivationRegistry>;

  constructor(
    private readonly ctx: { storage: RegistryStorage },
    private readonly env: Env,
  ) {}

  async fetch(request: Request): Promise<Response> {
    try {
      this.registry ??= openRegistry(this.ctx.storage, this.env);
      const registry = await this.registry;
      const path = new URL(request.url).pathname;
      if (path === '/manage') {
        const raw = await readBody(request, 4 * 1024 * 1024);
        const envelope = raw && AdminEnvelope.safeParse(JSON.parse(raw));
        if (!envelope || !envelope.success) return reply(400, { status: 'invalid_request' });
        const result = await registry.admin.execute(envelope.data);
        return reply(200, result);
      }
      if (path === '/community') {
        const result = CommunityReply.parse(await registry.admin.community.request(await parseBody(request)));
        const status = { ok: 200, conflict: 409, frame_taken: 409, unavailable: 503, invalid_key: 400, invalid_request: 400, forbidden: 403, rate_limited: 429 };
        return reply(status[result.status], result);
      }
      if (path !== '/activate') return reply(404, { status: 'not_found' });
      const result = await registry.activate(await parseBody(request));
      switch (result.status) {
        case 'issued':
        case 'reissued':
          return reply(200, result);
        case 'limit_reached':
          return reply(409, result);
        case 'unavailable':
          return reply(503, result);
        default:
          return reply(400, result);
      }
    } catch {
      this.registry = undefined;
      return reply(503, { status: 'unavailable' });
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin && origin !== SITE_ORIGIN) return reply(403, { status: 'forbidden' });
    if ((url.pathname === '/api/activate' || url.pathname === '/api/community') && origin === SITE_ORIGIN) {
      const headers = new Headers({
        'Access-Control-Allow-Origin': SITE_ORIGIN,
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      const response = await handle(request, env, url);
      response.headers.forEach((value, name) => headers.set(name, value));
      return new Response(response.body, { status: response.status, headers });
    }
    return handle(request, env, url);
  },
};

async function handle(request: Request, env: Env, url: URL) {
  if (!['/api/activate', '/api/manage', '/api/community'].includes(url.pathname)) return reply(404, { status: 'not_found' });
  if (request.method !== 'POST') return reply(405, { status: 'method_not_allowed' });
  if (url.search || request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return reply(400, { status: 'invalid_request' });
  }
  try {
    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    if (!(await env.LIMITER.limit({ key: 'ip:' + ip })).success) return reply(429, { status: 'rate_limited' });
    if (url.pathname === '/api/manage') return await manage(request, env, url.origin);
    const community = url.pathname === '/api/community';
    const body = (community ? CommunityRequest : ActivationRequestSchema).safeParse(await parseBody(request));
    if (!body.success) return reply(400, { status: 'invalid_request' });
    if ('key' in body.data) {
      const digest = await grantKeyDigest(body.data.key);
      if (!digest) return reply(400, { status: 'invalid_key' });
      if (!(await env.LIMITER.limit({ key: 'grant:' + digest })).success) return reply(429, { status: 'rate_limited' });
    }
    const ledger = env.LEDGER.getByName('supporters-v1');
    // 不转发浏览器的 Cookie、来源、查询串或地址。
    return await ledger.fetch(
      new Request(community ? 'https://ledger.invalid/community' : 'https://ledger.invalid/activate', {
        method: 'POST',
        body: JSON.stringify(body.data),
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  } catch {
    return reply(503, { status: 'unavailable' });
  }
}
