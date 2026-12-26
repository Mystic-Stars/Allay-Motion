import { useState } from 'react';
import { Button } from '@allay/ui/components/button';
import { Badge, Input, Textarea } from '@allay/ui/components/misc';
import { ArrowSquareOut, DownloadSimple, Ticket, ArrowsClockwise } from '@phosphor-icons/react';
import type { Application, Role } from '../../../../scripts/supporter-console/protocol';
import { CopyValue, Pages, Search, SelectField, roleName, short, when, type Panel, type T } from './common';

export function Inventory({ t, data, ask, openBatch }: Panel & { openBatch: (name: string) => void }) {
  const [role, setRole] = useState<Role>('supporter');
  const [count, setCount] = useState(20);
  const [query, setQuery] = useState('');
  const roles: Role[] = ['supporter', 'creator', 'gift'];
  const labels = roles.map((r) => roleName(r, t));
  const issue = t('生成并导出 TXT', 'Issue and export TXT');
  const rows = data.batches.filter((b) => b.name.includes(query.trim().toLowerCase()));
  const grants = new Map(data.grants.map((g) => [g.id, g]));
  return (
    <div className="columns">
      <section>
        <div className="tools between">
          <h2>{t('本机批次', 'Local batches')}</h2>
          <Search value={query} set={setQuery} placeholder={t('搜索批次 ID', 'Search batch ID')} />
        </div>
        <Pages t={t} items={rows} key={query} empty={t('没有匹配的本机批次。', 'No matching local batches.')}>
          {(list) => (
            <table>
              <thead>
                <tr>
                  <th>{t('批次 / 时间', 'Batch / date')}</th>
                  <th>{t('身份', 'Role')}</th>
                  <th>{t('数量', 'Count')}</th>
                  <th>{t('已绑定 / 未绑定 / 暂停', 'Bound / Unbound / Paused')}</th>
                  <th>{t('交付文件', 'Delivery')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((b) => {
                  const group = b.ids.flatMap((id) => grants.get(id) ?? []);
                  const active = group.filter((g) => g.active);
                  const used = active.filter((g) => g.bindings.length > 0).length;
                  return (
                    <tr key={b.name}>
                      <td>
                        <Button disabled={!group.length} variant="link" title={b.name} onClick={() => openBatch(b.name)}>
                          <code>{short(b.name.slice(6))}</code>
                        </Button>
                        <small className="block">{when(b.at, t)}</small>
                      </td>
                      <td>{b.role ? roleName(b.role, t) : '—'}</td>
                      <td>{b.ids.length || '—'}</td>
                      <td>{group.length ? [used, active.length - used, group.length - active.length].join(' / ') : '—'}</td>
                      <td>
                        {b.state === 'exported' ? (
                          <CopyValue text={b.name + '.txt'} t={t} />
                        ) : b.state === 'invalid' ? (
                          <span className="warn">{t('文件异常', 'Check file')}</span>
                        ) : (
                          <Button
                            variant="secondary"
                            disabled={data.frozen}
                            onClick={() =>
                              ask({
                                title: t('重试原批次', 'Retry original batch'),
                                description:
                                  t(
                                    '确认没有交付过这批码。重试不会生成新资格码，登记成功后会生成 TXT。',
                                    'Confirm this batch was never delivered. Retry registers the same keys and writes TXT after confirmation.',
                                  ) +
                                  ' ' +
                                  b.name,
                                op: { action: 'retry', name: b.name },
                              })
                            }
                          >
                            <ArrowsClockwise />
                            {t('重试原批次', 'Retry batch')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Pages>
        <p className="foot">
          {t(
            '按本机 JSON 与 TXT 对照。未绑定不代表未售出，交付文件也不能证明平台已经导入。',
            'Local JSON and TXT are checked together. Binding status does not track sales or platform imports.',
          )}
        </p>
      </section>
      <section>
        <h2>{t('新建批次', 'Create batch')}</h2>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            ask({
              title: issue,
              description:
                roleName(role, t) +
                ' × ' +
                count +
                ' · ' +
                t(
                  '先保存私有台账，登记成功后生成每行一码的 TXT。请勿重复导入。',
                  'Private records are saved first. Once registered, TXT contains one key per line. Import once only.',
                ),
              op: { action: 'issue', role, count },
            });
          }}
        >
          <label>
            {t('资格类型', 'Grant type')}
            <SelectField
              label={t('资格类型', 'Grant type')}
              value={roleName(role, t)}
              options={labels}
              onChange={(v) => setRole(roles[labels.indexOf(v)]!)}
            />
          </label>
          <label>
            {t('数量（1–100）', 'Quantity (1–100)')}
            <Input type="number" min={1} max={100} required value={count || ''} onChange={(e) => setCount(Number(e.currentTarget.value))} />
          </label>
          <Button type="submit" disabled={data.frozen}>
            <Ticket />
            {issue}
          </Button>
        </form>
        <hr />
        <h3>{t('本机目录', 'Local directory')}</h3>
        <CopyValue text={data.home} t={t} />
        <p>
          {t(
            '将 TXT 导入指定平台，或私发给一名收件人。JSON 仅供备份与重试，切勿外发。',
            'Import each TXT once or privately deliver each key to one recipient. Keep private JSON files for backups and retries.',
          )}
        </p>
      </section>
    </div>
  );
}

export function Reviews(props: Panel) {
  const { t, data } = props;
  const [query, setQuery] = useState('');
  const [state, setState] = useState(0);
  const labels = [t('待审核', 'Pending'), t('已通过', 'Approved'), t('未通过', 'Rejected')];
  const statuses = ['pending', 'approved', 'rejected'];
  const rows = data.applications.filter(
    (a) => a.state === statuses[state] && [a.id, a.grantId, a.profileUrl, a.videoUrl].some((value) => value?.includes(query.trim())),
  );
  return (
    <section>
      <div className="tools">
        <SelectField
          label={t('审核状态', 'Review status')}
          value={labels[state]!}
          options={labels}
          onChange={(label) => setState(labels.indexOf(label))}
        />
        <Search value={query} set={setQuery} placeholder={t('搜索申请 ID、资格 ID 或链接', 'Search application, grant or URL')} />
        <Badge>{rows.length}</Badge>
      </div>
      <Pages t={t} items={rows} key={query + state} empty={t('当前没有符合条件的申请。', 'No matching applications.')}>
        {(list) => list.map((a) => <Review key={a.id} {...props} row={a} />)}
      </Pages>
    </section>
  );
}

function Review({ t, row: a, data, ask, showGrant }: Panel & { row: Application }) {
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const approve = t('通过审核', 'Approve');
  const reject = t('驳回申请', 'Reject');
  function review(accept: boolean) {
    ask({
      title: accept ? approve : reject,
      description:
        (accept
          ? a.grantId
            ? t('为现有资格追加创作者身份。', 'Add creator to the existing grant.')
            : t('使用申请人自行保存的资格码创建新资格。', 'Create a grant using the key held by the applicant.')
          : t('驳回后申请人可查看反馈。', 'The applicant can see your feedback.')) +
        ' ' +
        note,
      op: { action: 'review', id: a.id, approve: accept, note },
    });
  }
  return (
    <article className="review">
      <div>
        <h3>
          {a.platform === 'bilibili' ? t('哔哩哔哩', 'Bilibili') : t('抖音', 'Douyin')} · {when(a.at, t)}
        </h3>
        <CopyValue text={a.id} t={t} />
        <div className="tools">
          <a href={a.profileUrl} target="_blank" rel="noreferrer noopener">
            {t('创作者主页', 'Profile')} <ArrowSquareOut />
          </a>
          <a href={a.videoUrl} target="_blank" rel="noreferrer noopener">
            {t('相关视频', 'Video')} <ArrowSquareOut />
          </a>
          {a.grantId && (
            <Button variant="link" onClick={() => showGrant(a.grantId!)}>
              {t('资格', 'Grant')} {short(a.grantId)}
            </Button>
          )}
        </div>
      </div>
      {a.state === 'pending' ? (
        <div className="stack">
          <label className="check">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.currentTarget.checked)} />
            {t(
              '已核实主页简介中的申请 ID、相关视频与粉丝数',
              'I verified the application ID in the bio, a relevant video and follower count',
            )}{' '}
            ({a.platform === 'bilibili' ? '≥ 10,000' : '≥ 25,000'})
          </label>
          <Textarea
            aria-label={t('审核反馈', 'Review feedback')}
            placeholder={t(
              '反馈对申请人可见，请勿填写私密信息（最多 120 字）',
              'Applicant-visible feedback, no private data (120 characters)',
            )}
            maxLength={120}
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
          />
          <div className="tools end">
            <Button variant="destructive" disabled={data.frozen} onClick={() => review(false)}>
              {reject}
            </Button>
            <Button variant="secondary" disabled={data.frozen || !checked} onClick={() => review(true)}>
              {approve}
            </Button>
          </div>
        </div>
      ) : (
        <p>{a.note || t('未附反馈', 'No feedback')}</p>
      )}
    </article>
  );
}

function eventName(value: string, t: T) {
  const map: Record<string, string> = {
    issue: t('生成资格', 'Issue'),
    bind: t('绑定设备', 'Bind'),
    replace: t('换绑', 'Replace'),
    reset: t('重置资格码', 'Reset'),
    claim: t('认领帧号', 'Claim'),
    pause: t('暂停', 'Pause'),
    resume: t('恢复', 'Resume'),
    restore: t('恢复备份', 'Restore'),
    creator: t('追加创作者', 'Add creator'),
    save: t('更新资料', 'Update profile'),
    apply: t('提交申请', 'Apply'),
    review: t('审核申请', 'Review'),
    hide: t('取消署名', 'Anonymize'),
    freeze: t('冻结台账', 'Freeze'),
    thaw: t('解除冻结', 'Thaw'),
  };
  return map[value] ?? value;
}

export function Audit({ t, data, ask, showGrant }: Panel) {
  const [query, setQuery] = useState('');
  const [code, setCode] = useState('');
  const [frame, setFrame] = useState('');
  const backup = t('导出备份', 'Export backup');
  const claim = t('认领帧号', 'Claim frame');
  const rows = data.events.filter((e) => [e.event, e.grantId, e.ref, eventName(e.event, t)].some((value) => value?.includes(query.trim())));
  return (
    <div className="columns">
      <section>
        <div className="tools between">
          <h2>{t('操作记录', 'Activity log')}</h2>
          <Search value={query} set={setQuery} placeholder={t('搜索操作、资格或关联 ID', 'Search event, grant or reference')} />
        </div>
        <Pages key={query} t={t} items={rows} empty={t('没有符合条件的记录。', 'No matching events.')}>
          {(list) => (
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('操作', 'Event')}</th>
                  <th>{t('资格 ID', 'Grant ID')}</th>
                  <th>{t('关联 ID', 'Reference')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id}>
                    <td>{when(e.at, t)}</td>
                    <td>{eventName(e.event, t)}</td>
                    <td>
                      {e.grantId ? (
                        <Button title={e.grantId} variant="link" onClick={() => showGrant(e.grantId!)}>
                          <code>{short(e.grantId)}</code>
                        </Button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{e.ref ? <code title={e.ref}>{short(e.ref)}</code> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Pages>
      </section>
      <section>
        <h2>{claim}</h2>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            ask({
              title: claim,
              description: t('请确认已核对付款。核销后将永久登记帧号', 'Verify payment before permanently assigning frame') + ' #' + frame,
              op: { action: 'claim', code, frame: Number(frame) },
            });
            setCode('');
          }}
        >
          <label>
            {t('短期认领码', 'Claim code')}
            <Input
              type="password"
              required
              maxLength={80}
              autoComplete="off"
              placeholder="AM-C1.…"
              value={code}
              onChange={(e) => setCode(e.currentTarget.value)}
            />
          </label>
          <label>
            {t('帧号', 'Frame')}
            <Input type="number" required min={1} max={999999} value={frame} onChange={(e) => setFrame(e.currentTarget.value)} />
          </label>
          <Button type="submit" disabled={data.frozen}>
            {claim}
          </Button>
        </form>
        <hr />
        <h3>{t('台账备份', 'Back up ledger')}</h3>
        <p>
          {t(
            '保存在本机目录。快照含私有记录和设备摘要，请加密保管。',
            'Saves locally. The snapshot includes private records and device digests. Keep it encrypted.',
          )}
        </p>
        <Button variant="secondary" onClick={() => ask({ title: backup, description: data.home, op: { action: 'backup' } })}>
          <DownloadSimple />
          {backup}
        </Button>
      </section>
    </div>
  );
}
