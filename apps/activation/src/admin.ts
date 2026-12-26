import { z } from 'zod';
import { base64Url, EntitlementSchema, parseDeviceCode } from '../../desktop/src/shared/supporters';
import { BackupSchema, type Command, type Envelope, GrantRow } from './admin-schema';
import type { RegistryStorage } from './registry';
import { Community } from './community';

export async function claimDigest(code: string) {
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))));
}

const Binding = z.strictObject({ slot: z.int(), id: z.uuidv4(), device: z.string() });
const findGrant = (storage: RegistryStorage, id: string) => {
  const [row] = storage.sql.exec('SELECT id,digest,entitlement,active,revision FROM grants WHERE id=?', id);
  return row ? GrantRow.parse(row) : null;
};

export class SupporterAdmin {
  readonly community: Community;
  constructor(private readonly storage: RegistryStorage) {
    const { sql } = storage;
    sql.exec('CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, event TEXT NOT NULL, grantId TEXT, at INTEGER NOT NULL, ref TEXT) STRICT');
    sql.exec('CREATE TABLE IF NOT EXISTS frames (grantId TEXT PRIMARY KEY REFERENCES grants(id), frame INTEGER NOT NULL UNIQUE) STRICT');
    sql.exec(
      'CREATE TABLE IF NOT EXISTS claims (grantId TEXT PRIMARY KEY REFERENCES grants(id), proof TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL) STRICT',
    );
    sql.exec('CREATE TABLE IF NOT EXISTS requests (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT');
    sql.exec('CREATE TABLE IF NOT EXISTS maintenance (flag INTEGER PRIMARY KEY CHECK (flag=1)) STRICT');
    this.community = new Community(storage, this);
  }

  get frozen() {
    return [...this.storage.sql.exec('SELECT 1 FROM maintenance')].length !== 0;
  }

  record(event: string, grantId?: string, ref?: string) {
    this.storage.sql.exec(
      "INSERT INTO events VALUES(?,?,NULLIF(?,''),?,NULLIF(?,''))",
      crypto.randomUUID(),
      event,
      grantId ?? '',
      Date.now(),
      ref ?? '',
    );
  }

  putClaim(id: string, proof: string) {
    this.storage.sql.exec('INSERT OR REPLACE INTO claims(grantId,proof,expires) VALUES(?,?,?)', id, proof, Date.now() + 48 * 3600_000);
  }

  addGrant(id: string, digest: string, entitlement: z.infer<typeof EntitlementSchema>) {
    const { sql } = this.storage;
    sql.exec('INSERT INTO grants (id,digest,entitlement) VALUES (?,?,?)', id, digest, JSON.stringify(entitlement));
    if (entitlement.frame) sql.exec('INSERT INTO frames VALUES(?,?)', id, entitlement.frame);
    this.record('issue', id);
  }

  private bindings(id: string) {
    return [...this.storage.sql.exec('SELECT slot,id,device FROM bindings WHERE grantId=? ORDER BY slot', id)].map((row) => Binding.parse(row));
  }

  replace(grantId: string, bindingId: string, deviceId: string): 'replaced' | 'unchanged' | 'stale' {
    if (!findGrant(this.storage, grantId)?.active) return 'stale';
    const rows = this.bindings(grantId);
    if (!rows.some((b) => b.id === bindingId)) return 'stale';
    if (rows.some((b) => b.device === deviceId)) return 'unchanged';
    const { sql } = this.storage;
    sql.exec('UPDATE bindings SET id = ?, device = ? WHERE grantId = ? AND id = ?', crypto.randomUUID(), deviceId, grantId, bindingId);
    sql.exec('UPDATE grants SET revision = revision + 1 WHERE id = ?', grantId);
    this.record('replace', grantId, bindingId);
    return 'replaced';
  }

  // 只有签名和时间窗都通过后才能调用。事务同时覆盖请求去重、旧绑定检查与写入。
  async execute({ nonce, command, time }: Envelope) {
    const { sql } = this.storage;
    const device = command.action === 'replace' ? await parseDeviceCode(command.deviceCode) : null;
    return this.storage.transactionSync(() => {
      if (Math.abs(Date.now() - time) > 120_000) return { status: 'expired' };
      sql.exec('DELETE FROM requests WHERE expires < ?', Date.now());
      if ([...sql.exec('SELECT 1 FROM requests WHERE nonce=?', nonce)].length) return { status: 'replay' };
      sql.exec('INSERT INTO requests VALUES(?,?)', nonce, time + 120_000);
      return this.run(command, device);
    });
  }

  private run(cmd: Command, deviceId: string | null): object {
    const { sql } = this.storage;
    if (this.frozen && !['freeze', 'thaw', 'backup', 'list', 'applications', 'restore'].includes(cmd.action)) return { status: 'unavailable' };
    switch (cmd.action) {
      case 'freeze':
      case 'thaw':
        if (cmd.action === 'freeze') sql.exec('INSERT OR IGNORE INTO maintenance VALUES(1)');
        else sql.exec('DELETE FROM maintenance');
        this.record(cmd.action);
        return { status: 'ok', frozen: this.frozen };
      case 'applications':
      case 'review':
      case 'hide':
        return this.community.manage(cmd);
      case 'issue': {
        for (const grant of cmd.grants) {
          const old = findGrant(this.storage, grant.id);
          if (old) {
            if (old.digest !== grant.digest || old.entitlement !== JSON.stringify(grant.entitlement)) throw new Error('conflicting batch');
          } else {
            if ([...sql.exec('SELECT 1 FROM applications WHERE digest=?', grant.digest)].length) throw new Error('reserved digest');
            this.addGrant(grant.id, grant.digest, grant.entitlement);
          }
        }
        return { status: 'ok', count: cmd.grants.length };
      }
      case 'claim': {
        const [row] = sql.exec('SELECT grantId FROM claims WHERE proof=? AND expires>=?', cmd.proof, Date.now());
        if (!row) return { status: 'invalid_claim' };
        const id = z.object({ grantId: z.uuidv4() }).parse(row).grantId;
        const grant = findGrant(this.storage, id);
        if (!grant?.active) return { status: 'inactive' };
        const record = EntitlementSchema.parse(JSON.parse(grant.entitlement));
        if (!record.roles.includes('supporter') || record.frame) return { status: 'unavailable' };
        if ([...sql.exec('SELECT 1 FROM frames WHERE frame=?', cmd.frame)].length) return { status: 'frame_taken' };
        sql.exec('INSERT INTO frames VALUES(?,?)', id, cmd.frame);
        sql.exec('UPDATE grants SET entitlement=?,revision=revision+1 WHERE id=?', JSON.stringify({ ...record, frame: cmd.frame }), id);
        sql.exec('DELETE FROM claims WHERE grantId=?', id);
        this.record('claim', id);
        return { status: 'ok', grantId: id, frame: cmd.frame };
      }
      case 'backup': {
        const data = BackupSchema.parse({
          formatVersion: 1,
          grants: [...sql.exec('SELECT * FROM grants')],
          bindings: [...sql.exec('SELECT * FROM bindings')],
          events: [...sql.exec('SELECT * FROM events')],
          frames: [...sql.exec('SELECT * FROM frames')],
          profiles: [...sql.exec('SELECT * FROM profiles')],
          applications: [...sql.exec('SELECT * FROM applications')],
          claims: [...sql.exec('SELECT * FROM claims WHERE expires >= ?', Date.now())],
          requests: [...sql.exec('SELECT * FROM requests WHERE expires >= ?', Date.now())],
          frozen: this.frozen,
        });
        return { status: 'ok', data };
      }
      case 'restore': {
        if ([...sql.exec('SELECT 1 FROM grants UNION ALL SELECT 1 FROM applications UNION ALL SELECT 1 FROM events LIMIT 1')].length)
          return { status: 'not_empty' };
        const frames = new Map(cmd.data.frames.map((row) => [row.grantId, row.frame]));
        if (frames.size !== cmd.data.frames.length) throw new Error('duplicate frames');
        for (const g of cmd.data.grants) {
          if (EntitlementSchema.parse(JSON.parse(g.entitlement)).frame !== frames.get(g.id)) throw new Error('invalid frames');
          sql.exec(
            'INSERT INTO grants(id,digest,entitlement,active,revision) VALUES(?,?,?,?,?)',
            g.id,
            g.digest,
            g.entitlement,
            g.active,
            g.revision,
          );
        }
        for (const f of cmd.data.frames) sql.exec('INSERT INTO frames VALUES(?,?)', f.grantId, f.frame);
        for (const b of cmd.data.bindings) sql.exec('INSERT INTO bindings VALUES(?,?,?,?)', b.grantId, b.slot, b.id, b.device);
        for (const p of cmd.data.profiles ?? []) sql.exec('INSERT INTO profiles(grantId,name) VALUES(?,?)', p.grantId, p.name);
        for (const a of cmd.data.applications ?? []) {
          const [owner] = sql.exec('SELECT id FROM grants WHERE digest=?', a.digest);
          const id = owner ? z.object({ id: z.uuidv4() }).parse(owner).id : null;
          if (id !== a.grantId || (a.state === 'approved' && !id)) throw new Error('application owner mismatch');
          sql.exec(
            "INSERT INTO applications(id,digest,grantId,platform,profileUrl,videoUrl,state,note,at) VALUES(?,?,NULLIF(?,''),?,?,?,?,?,?)",
            a.id, a.digest, a.grantId ?? '', a.platform, a.profileUrl, a.videoUrl, a.state, a.note, a.at,
          );
        }
        for (const c of cmd.data.claims ?? []) {
          if (c.expires >= Date.now()) sql.exec('INSERT INTO claims VALUES(?,?,?)', c.grantId, c.proof, c.expires);
        }
        for (const r of cmd.data.requests ?? []) {
          if (r.expires >= Date.now()) sql.exec('INSERT OR IGNORE INTO requests VALUES(?,?)', r.nonce, r.expires);
        }
        if (cmd.data.frozen) sql.exec('INSERT OR IGNORE INTO maintenance VALUES(1)');
        for (const e of cmd.data.events)
          sql.exec("INSERT INTO events VALUES(?,?,NULLIF(?,''),?,NULLIF(?,''))", e.id, e.event, e.grantId ?? '', e.at, e.ref ?? '');
        this.record('restore');
        return { status: 'ok', count: cmd.data.grants.length };
      }
    }
    const g = findGrant(this.storage, cmd.grantId);
    if (!g) return { status: 'not_found' };
    switch (cmd.action) {
      case 'list':
        return {
          status: 'ok',
          active: !!g.active,
          entitlement: EntitlementSchema.parse(JSON.parse(g.entitlement)),
          bindings: this.bindings(g.id).map((b) => ({ slot: b.slot, bindingId: b.id, suffix: b.device.slice(-4) })),
        };
      case 'replace':
        return { status: deviceId ? this.replace(g.id, cmd.bindingId, deviceId) : 'invalid_device' };
      case 'reset':
        if ([...sql.exec('SELECT 1 FROM applications WHERE digest=?', cmd.digest)].length) return { status: 'conflict' };
        sql.exec('UPDATE grants SET digest=?,revision=revision+1 WHERE id=?', cmd.digest, g.id);
        this.community.reset(g.id);
        break;
      case 'creator': {
        const current = EntitlementSchema.parse(JSON.parse(g.entitlement));
        if (!current.roles.includes('creator')) current.roles.push('creator');
        sql.exec('UPDATE grants SET entitlement=?,revision=revision+1 WHERE id=?', JSON.stringify(current), g.id);
        break;
      }
      case 'pause':
      case 'resume':
        sql.exec('UPDATE grants SET active=?,revision=revision+1 WHERE id=?', cmd.action === 'pause' ? 0 : 1, g.id);
        break;
    }
    sql.exec('DELETE FROM claims WHERE grantId=?', g.id);
    this.record(cmd.action, g.id);
    return { status: 'ok' };
  }
}
