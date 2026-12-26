import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { CommunityRequest, CommunityReply, type Profile } from '../../../../activation/src/community-schema';
import { ACTIVATION_API } from '../../../../desktop/src/shared/supporter-links';
import { DigestSchema } from '../../../../desktop/src/shared/supporters';

type Request = z.infer<typeof CommunityRequest>;
type Failure = Exclude<z.infer<typeof CommunityReply>['status'], 'ok'>;
type Action = Exclude<Request, { action: 'wall' }>;
export type Application = Omit<Extract<Action, { action: 'apply' }>, 'key' | 'action'>;

export async function community(request: Request, signal: AbortSignal): Promise<z.infer<typeof CommunityReply>> {
  const parsed = CommunityRequest.safeParse(request);
  if (!parsed.success) return { status: 'invalid_request' };
  try {
    const response = await fetch((import.meta.env.DEV ? '' : ACTIVATION_API) + '/api/community', {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    return CommunityReply.parse(await response.json());
  } catch {
    return { status: 'unavailable' };
  }
}

// 永久资格码只在当前页内存中保留。切换用户或离开页面后，迟到的响应不能重新写入个人资料。
export function useSession() {
  const key = useRef('');
  const pending = useRef<AbortController | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState<Action['action'] | null>(null);
  const [error, setError] = useState<Failure | null>(null);

  function clear() {
    pending.current?.abort();
    pending.current = null;
    key.current = '';
    setProfile(null);
    setBusy(null);
    setError(null);
  }
  useEffect(() => () => pending.current?.abort(), []);

  async function send(request: Action) {
    if (pending.current) return false;
    if (!request.key.startsWith('AM-K1.') || !DigestSchema.safeParse(request.key.slice(6)).success) {
      setError('invalid_key');
      return false;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(request.action);
    setError(null);
    const result = await community(request, controller.signal);
    if (controller.signal.aborted) return false;
    pending.current = null;
    setBusy(null);
    if ('profile' in result) {
      key.current = request.key;
      setProfile(result.profile);
      return true;
    }
    setError(result.status === 'ok' ? 'unavailable' : result.status);
    return false;
  }

  return {
    profile, busy, error, clear,
    dismiss: () => setError(null),
    load: (value?: string) => send({ action: 'profile', key: value?.trim() ?? key.current }),
    save: (name: string | null, frame?: number) => send({ action: 'save', key: key.current, name, frame }),
    apply: (details: Application, receipt?: string) => send({ action: 'apply', key: receipt ?? key.current, ...details }),
  };
}
export type Session = ReturnType<typeof useSession>;
