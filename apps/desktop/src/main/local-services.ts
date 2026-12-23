/// <reference types="vite/client" />
import { randomUUID } from 'node:crypto';
import type { LocalService, LocalServiceHost, LocalServiceModule } from '@allay/host-api';
import { AnimationAction, AnimationResult, type LocalAnimationRequest } from '../shared/local-animation';
import { ServiceId, ServiceMessages, type ServiceAction, type ServiceInfo } from '../shared/local-services';

type Entry = { messages: ServiceInfo['messages']; load: () => Promise<LocalServiceModule> };

// 只预读双语说明。主进程入口独立于随开发模式自动加载的界面模块，不需要开发模式。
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

type Session = { status: ServiceInfo['status']; service?: LocalService; copying?: boolean; connection?: string; granting?: boolean; grant?: string };

export class LocalServices {
  private readonly sessions = new Map<string, Session>();

  constructor(private readonly entries: ReadonlyMap<string, Entry>, private readonly host: {
    /** 主窗口还在 */
    enabled(): boolean;
    /** 开发模式开着：只管写模板用的工具，不管能不能启动连接 */
    templateDev(): boolean;
    confirm(messages: Entry['messages'], action: 'start' | 'copy' | 'grantOpen' | 'grantNew' | 'export', name?: string): Promise<boolean>;
    animation(request: LocalAnimationRequest): Promise<AnimationResult>;
    copy(id: string, environment: Record<string, string>): Promise<void>;
    sdkMetadata: LocalServiceHost['sdkMetadata'];
    changed(): void;
  }) {}

  list(): ServiceInfo[] {
    return Array.from(this.entries, ([id, { messages }]) => ({ id, messages, status: this.sessions.get(id)?.status ?? 'off' }));
  }

  /** 这个授权编号现在还能不能改动画：界面请主进程替客户端写文件时再查一次 */
  granted(grant: string): boolean {
    return this.host.enabled() && [...this.sessions.values()].some((s) => s.grant === grant && s.status === 'editing');
  }

  stopAll(): void {
    for (const id of this.sessions.keys()) this.stop(id);
  }

  /** 收回动画授权，连接还在 */
  private release(session: Session): void {
    const connection = session.grant;
    session.grant = undefined;
    if (connection) void this.host.animation({ connection, action: 'revoke' }).catch(() => undefined);
  }

  private revoke(session: Session): void {
    session.connection = undefined;
    session.granting = false;
    this.release(session);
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
    // 用户可能在确认或装载期间关闭或重载窗口。过期回调不能复活服务。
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
          templateDev: () => current() && this.host.templateDev(),
          sdkMetadata: () => {
            if (!this.host.templateDev() || !current() || !this.host.enabled() || !session.connection) throw new Error('Inactive service');
            return this.host.sdkMetadata();
          },
          animation: async (raw) => {
            const connection = session.grant;
            const allowed = () => current() && this.host.enabled() && session.grant === connection && session.status === 'editing';
            if (!connection || !allowed()) return { error: 'inactive' };
            const action = AnimationAction.parse(raw);
            if (action.name === 'start_export') {
              const approved = await this.host.confirm(entry.messages, 'export');
              if (!approved || !allowed()) return { error: 'unavailable' };
            }
            const result = AnimationResult.parse(await this.host.animation({ connection, action }));
            if (!allowed()) return { error: 'inactive' };
            if ('error' in result && result.error === 'inactive') {
              session.grant = undefined;
              change('connected');
            }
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
      } else if (action === 'grant' && (session.status === 'connected' || session.status === 'blocked') && session.connection && !session.granting) {
        const connection = session.connection;
        const stale = () => !current() || connection !== session.connection || !this.host.enabled();
        session.granting = true;
        // 每次授权用新的编号：旧授权的请求不会落到新授权上
        const grant = randomUUID();
        const open = await this.host.animation({ connection: grant, action: 'describe' });
        if (stale()) return;
        if (!('target' in open)) change('blocked');
        else if (await (open.title === null ? this.host.confirm(entry.messages, 'grantNew') : this.host.confirm(entry.messages, 'grantOpen', open.title))) {
          if (stale()) return;
          session.grant = grant;
          const result = await this.host.animation({ connection: grant, action: { grant: open.target } });
          if (stale()) return;
          if (!('ok' in result)) session.grant = undefined;
          change('ok' in result ? 'editing' : 'blocked');
        }
        if (!stale()) session.granting = false;
      } else if (action === 'revoke' && session.status === 'editing') {
        this.release(session);
        change('connected');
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
