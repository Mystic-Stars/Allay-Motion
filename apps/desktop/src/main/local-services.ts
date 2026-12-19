/// <reference types="vite/client" />
import { randomUUID } from 'node:crypto';
import type { LocalService, LocalServiceHost, LocalServiceModule } from '@allay/host-api';
import { AnimationAction, AnimationResult, type LocalAnimationRequest } from '../shared/local-animation';
import { ServiceId, ServiceMessages, type ServiceAction, type ServiceInfo } from '../shared/local-services';

type Entry = { messages: ServiceInfo['messages']; load: () => Promise<LocalServiceModule> };

// 只预读双语说明。主进程入口独立于随开发模式自动加载的界面模块。
export function discoverServices(
  manifests = import.meta.glob('../../../../packages/optional/*/src/service.json', { eager: true, import: 'default' }),
  loaders = import.meta.glob<LocalServiceModule>('../../../../packages/optional/*/src/service.ts'),
) {
  const entries = new Map<string, Entry>();
  for (const [path, manifest] of Object.entries(manifests)) {
    const id = ServiceId.safeParse(path.split('/').at(-3));
    const messages = ServiceMessages.safeParse(manifest);
    const load = loaders[path.replace(/\.json$/, '.ts')];
    if (id.success && messages.success && load) entries.set(id.data, { messages: messages.data, load });
  }
  return entries;
}

type Session = { status: ServiceInfo['status']; service?: LocalService; copying?: boolean; connection?: string; granting?: boolean; created?: boolean };

export class LocalServices {
  private readonly sessions = new Map<string, Session>();

  constructor(private readonly entries: ReadonlyMap<string, Entry>, private readonly host: {
    enabled(): boolean;
    confirm(messages: Entry['messages'], action: 'start' | 'copy' | 'grant' | 'export'): Promise<boolean>;
    animation(request: LocalAnimationRequest): Promise<AnimationResult>;
    copy(id: string, environment: Record<string, string>): Promise<void>;
    sdkMetadata: LocalServiceHost['sdkMetadata'];
    changed(): void;
  }) {}

  list(): ServiceInfo[] {
    return Array.from(this.entries, ([id, { messages }]) => ({ id, messages, status: this.sessions.get(id)?.status ?? 'off' }));
  }

  stopAll(): void {
    for (const id of this.sessions.keys()) this.stop(id);
  }

  private revoke(session: Session): void {
    const connection = session.connection;
    session.connection = undefined;
    session.created = session.granting = false;
    if (connection) void this.host.animation({ connection, action: 'revoke' }).catch(() => undefined);
  }

  private stop(id: string): void {
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id);
    this.revoke(session);
    session.service?.dispose();
    this.host.changed();
  }

  async act(id: string, action: ServiceAction): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (action === 'stop' || !this.host.enabled()) return this.stop(id);
    const previous = this.sessions.get(id);
    if (action === 'start' && previous && previous.status !== 'failed') return;
    const session: Session | undefined = action === 'start' ? { status: 'starting' } : previous;
    if (!session) return;
    // 用户可能在确认或装载期间关闭开发模式或重载窗口。过期回调不能复活服务。
    const current = () => this.sessions.get(id) === session;
    const change = (status: Session['status']) => {
      if (!current()) return;
      session.status = status;
      this.host.changed();
    };
    const failed = () => {
      if (!current() || session.status === 'failed') return;
      this.revoke(session);
      const service = session.service;
      session.service = undefined;
      change('failed');
      service?.dispose();
    };
    try {
      if (action === 'start') {
        this.sessions.set(id, session);
        change('starting');
        const allowed = await this.host.confirm(entry.messages, action);
        if (!current()) return;
        if (!allowed || !this.host.enabled()) return this.stop(id);
        const module = await entry.load();
        if (!current()) return;
        const service = await module.activate({
          sdkMetadata: () => {
            if (!current() || !this.host.enabled() || !session.connection) throw new Error('Inactive service');
            return this.host.sdkMetadata();
          },
          animation: async (raw) => {
            const connection = session.connection;
            const allowed = () => current() && this.host.enabled() && session.connection === connection && session.status === 'editing';
            if (!connection || !allowed()) return { error: 'inactive' };
            const action = AnimationAction.parse(raw);
            if ((action.name === 'create_animation') === !!session.created) return { error: 'invalid' };
            if (action.name === 'start_export') {
              const approved = await this.host.confirm(entry.messages, 'export');
              if (!approved || !allowed()) return { error: 'unavailable' };
            }
            const result = AnimationResult.parse(await this.host.animation({ connection, action }));
            if (!allowed()) return { error: 'inactive' };
            if ('error' in result && result.error === 'inactive') change('blocked');
            if (action.name === 'create_animation' && 'ok' in result) session.created = true;
            return result;
          },
          connected: () => {
            if (!current() || session.status !== 'listening') return;
            session.connection = randomUUID();
            change('connected');
          },
          disconnected: () => {
            if (!current() || !session.connection) return;
            this.revoke(session);
            change('listening');
          },
          failed,
        });
        if (!current() || session.status !== 'starting') return service.dispose();
        session.service = service;
        change('listening');
      } else if (action === 'copy' && session.status === 'listening' && session.service && !session.copying) {
        session.copying = true;
        const approved = await this.host.confirm(entry.messages, action);
        if (approved && current() && this.host.enabled() && session.status === 'listening') await this.host.copy(id, session.service.environment());
        session.copying = false;
      } else if (action === 'grant' && session.status === 'connected' && session.connection && !session.granting) {
        const connection = session.connection;
        session.granting = true;
        const approved = await this.host.confirm(entry.messages, 'grant');
        if (!current() || connection !== session.connection || !this.host.enabled()) return;
        if (approved) {
          const result = await this.host.animation({ connection, action: 'grant' });
          if (!current() || connection !== session.connection) return;
          change('ok' in result ? 'editing' : 'blocked');
        }
        session.granting = false;
      } else if (action === 'disconnect' && session.connection) {
        this.revoke(session);
        session.service?.disconnect();
        change('listening');
      }
    } catch {
      failed();
    }
  }
}
