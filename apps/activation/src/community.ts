import { z } from 'zod';
import { EntitlementSchema } from '../../desktop/src/shared/supporters';
import type { SupporterAdmin } from './admin';
import { GrantRow } from './admin-schema';
import {
  ApplicationRow,
  type CommunityCommand,
  type CommunityReply,
  CommunityRequest,
  ProfileSchema,
  WallRowSchema,
} from './community-schema';
import { grantKeyDigest } from './issuance';
import type { RegistryStorage } from './registry';

type Grant = z.infer<typeof GrantRow>;
type Application = z.infer<typeof ApplicationRow>;
type Request = z.infer<typeof CommunityRequest>;
type Reply = z.infer<typeof CommunityReply>;
const WallEntry = WallRowSchema.omit({ creator: true }).extend({ entitlement: z.string().max(256) });
const Details = ProfileSchema.pick({ name: true, used: true });
const RESUBMIT_INTERVAL = 24 * 3600_000;

export class Community {
  constructor(
    private readonly storage: RegistryStorage,
    private readonly admin: SupporterAdmin,
  ) {
    const { sql } = storage;
    sql.exec('CREATE TABLE IF NOT EXISTS profiles (grantId TEXT PRIMARY KEY REFERENCES grants(id), name TEXT NOT NULL) STRICT');
    sql.exec(`
      CREATE TABLE IF NOT EXISTS applications (
        id TEXT PRIMARY KEY,
        digest TEXT NOT NULL UNIQUE,
        grantId TEXT UNIQUE REFERENCES grants(id),
        platform TEXT NOT NULL,
        profileUrl TEXT NOT NULL,
        videoUrl TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending','approved','rejected')),
        note TEXT NOT NULL,
        at INTEGER NOT NULL
      ) STRICT
    `);
  }

  private grant(digest: string) {
    const [row] = this.storage.sql.exec('SELECT * FROM grants WHERE digest=?', digest);
    return row ? GrantRow.parse(row) : null;
  }

  async request(input: unknown): Promise<Reply> {
    const parsed = CommunityRequest.safeParse(input);
    if (!parsed.success) return { status: 'invalid_request' };
    const cmd = parsed.data;
    try {
      if (cmd.action === 'wall') return this.wall();
      const digest = await grantKeyDigest(cmd.key);
      if (!digest) return { status: 'invalid_key' };
      // 异步摘要算完后才检查资格和申请的归属。读、写、审计和回执取自同一次事务。
      return this.storage.transactionSync((): Reply => {
        if (cmd.action !== 'profile' && this.admin.frozen) return { status: 'unavailable' };
        const grant = this.grant(digest);
        if (grant && !grant.active) return { status: 'invalid_key' };
        const [row] = this.storage.sql.exec('SELECT * FROM applications WHERE digest=?', digest);
        const application = row ? ApplicationRow.parse(row) : null;
        if (application && application.grantId !== (grant?.id ?? null)) return { status: 'conflict' };
        switch (cmd.action) {
          case 'apply':
            return this.apply(cmd, digest, grant, application);
          case 'save':
            return grant ? this.save(cmd, grant, application) : { status: 'invalid_key' };
          case 'profile':
            return grant || application ? this.profile(grant, application) : { status: 'invalid_key' };
        }
      });
    } catch {
      return { status: 'unavailable' };
    }
  }

  private wall(): Reply {
    const rows = this.storage.sql.exec(`
      SELECT f.frame, p.name, g.entitlement
      FROM frames f JOIN grants g ON g.id=f.grantId
      LEFT JOIN profiles p ON p.grantId=g.id AND g.active=1
      ORDER BY f.frame
    `);
    return {
      status: 'ok',
      rows: Array.from(rows, (row) => {
        const { frame, name, entitlement } = WallEntry.parse(row);
        // 匿名和暂停的资格仍占用帧号，不对外显示角色。
        const creator = name !== null && EntitlementSchema.parse(JSON.parse(entitlement)).roles.includes('creator');
        return { frame, name, creator };
      }),
    };
  }

  private profile(grant: Grant | null, application: Pick<Application, 'id' | 'state' | 'note'> | null): Reply {
    const info = grant ? EntitlementSchema.parse(JSON.parse(grant.entitlement)) : { roles: [] };
    const [details] = grant
      ? this.storage.sql.exec(
          'SELECT (SELECT name FROM profiles WHERE grantId=?) AS name, count(*) AS used FROM bindings WHERE grantId=?',
          grant.id,
          grant.id,
        )
      : [{ name: null, used: 0 }];
    return {
      status: 'ok',
      profile: ProfileSchema.parse({
        ...info,
        ...Details.parse(details),
        ...(application && { application: { id: application.id, state: application.state, note: application.note } }),
      }),
    };
  }

  private save(cmd: Extract<Request, { action: 'save' }>, grant: Grant, application: Application | null): Reply {
    const { sql } = this.storage;
    const info = EntitlementSchema.parse(JSON.parse(grant.entitlement));
    if (cmd.frame !== undefined) {
      if (!info.roles.includes('supporter')) return { status: 'forbidden' };
      if (info.frame !== undefined && cmd.frame !== info.frame) return { status: 'conflict' };
      if (info.frame === undefined) {
        if ([...sql.exec('SELECT 1 FROM frames WHERE frame=?', cmd.frame)].length) return { status: 'frame_taken' };
        grant.entitlement = JSON.stringify({ ...info, frame: cmd.frame });
        sql.exec('INSERT INTO frames VALUES(?,?)', grant.id, cmd.frame);
        sql.exec('UPDATE grants SET entitlement=?, revision=revision+1 WHERE id=?', grant.entitlement, grant.id);
        sql.exec('DELETE FROM claims WHERE grantId=?', grant.id);
      }
    }
    if (cmd.name === null) sql.exec('DELETE FROM profiles WHERE grantId=?', grant.id);
    else sql.exec('INSERT OR REPLACE INTO profiles(grantId,name) VALUES(?,?)', grant.id, cmd.name);
    this.admin.record('save', grant.id);
    return this.profile(grant, application);
  }

  private apply(cmd: Extract<Request, { action: 'apply' }>, digest: string, grant: Grant | null, previous: Application | null): Reply {
    if (grant && EntitlementSchema.parse(JSON.parse(grant.entitlement)).roles.includes('creator')) return { status: 'forbidden' };
    const { platform, profileUrl, videoUrl } = cmd;
    if (previous) {
      const unchanged = previous.platform === platform && previous.profileUrl === profileUrl && previous.videoUrl === videoUrl;
      if (previous.state === 'pending' && unchanged) return this.profile(grant, previous);
      if (previous.state !== 'rejected') return { status: 'conflict' };
      if (Date.now() - previous.at < RESUBMIT_INTERVAL) return { status: 'rate_limited' };
    }
    const { sql } = this.storage;
    // 重新申请更换 ID，维护者按旧列表审核时不能误批新材料。
    if (previous) sql.exec('DELETE FROM applications WHERE id=?', previous.id);
    const id = crypto.randomUUID();
    sql.exec(
      `INSERT INTO applications(id,digest,grantId,platform,profileUrl,videoUrl,state,note,at)
       VALUES(?,?,NULLIF(?,''),?,?,?,'pending','',?)`,
      id,
      digest,
      grant?.id ?? '',
      platform,
      profileUrl,
      videoUrl,
      Date.now(),
    );
    this.admin.record('apply', grant?.id, id);
    return this.profile(grant, { id, state: 'pending', note: '' });
  }

  /** 管理事务先更新资格码，再同步已关联的申请。旧码不能查询或修改新身份。 */
  reset(grantId: string) {
    this.storage.sql.exec('UPDATE applications SET digest=(SELECT digest FROM grants WHERE id=?) WHERE grantId=?', grantId, grantId);
  }

  /** 只由签名管理请求在去重事务中调用。 */
  manage(cmd: CommunityCommand) {
    const { sql } = this.storage;
    switch (cmd.action) {
      case 'applications': {
        const rows = sql.exec("SELECT * FROM applications ORDER BY state='pending' DESC, at DESC, id");
        return { status: 'ok', rows: Array.from(rows, (row) => ApplicationRow.parse(row)) };
      }
      case 'hide':
        if (![...sql.exec('SELECT 1 FROM grants WHERE id=?', cmd.grantId)].length) return { status: 'not_found' };
        sql.exec('DELETE FROM profiles WHERE grantId=?', cmd.grantId);
        this.admin.record('hide', cmd.grantId);
        return { status: 'ok' };
      case 'review': {
        const [row] = sql.exec('SELECT * FROM applications WHERE id=?', cmd.id);
        if (!row) return { status: 'not_found' };
        const application = ApplicationRow.parse(row);
        if (application.state !== 'pending') return { status: 'conflict' };
        const grant = this.grant(application.digest);
        if (application.grantId !== (grant?.id ?? null)) return { status: 'conflict' };
        let grantId = grant?.id;
        if (cmd.approve) {
          if (grant) {
            if (!grant.active) return { status: 'inactive' };
            const info = EntitlementSchema.parse(JSON.parse(grant.entitlement));
            if (!info.roles.includes('creator')) info.roles.push('creator');
            sql.exec('UPDATE grants SET entitlement=?, revision=revision+1 WHERE id=?', JSON.stringify(info), grant.id);
            sql.exec('DELETE FROM claims WHERE grantId=?', grant.id);
          } else {
            grantId = crypto.randomUUID();
            this.admin.addGrant(grantId, application.digest, { roles: ['creator'] });
          }
        }
        sql.exec(
          "UPDATE applications SET grantId=NULLIF(?,''), state=?, note=? WHERE id=?",
          grantId ?? '',
          cmd.approve ? 'approved' : 'rejected',
          cmd.note,
          cmd.id,
        );
        this.admin.record('review', grantId, cmd.id);
        return { status: 'ok', ...(cmd.approve && { grantId }) };
      }
    }
  }
}
