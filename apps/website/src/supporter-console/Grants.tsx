import { useState } from 'react';
import { Button } from '@allay/ui/components/button';
import { Badge, Input } from '@allay/ui/components/misc';
import { Key, MagnifyingGlass, ArrowsLeftRight } from '@phosphor-icons/react';
import { MAX_SUPPORTER_DEVICES } from '../../../desktop/src/shared/supporters';
import { CopyValue, Pages, Search, SelectField, roles, short, when, type Panel } from './common';
import type { Grant } from '../../../../scripts/supporter-console/protocol';

type Props = Panel & { selected: string; batch: string; clearBatch: () => void; lookup: (value: string) => void };

export function Grants(props: Props) {
  const { t, data, selected, batch, clearBatch, showGrant, lookup } = props;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(0);
  const [keyQuery, setKeyQuery] = useState('');
  const [useKey, setUseKey] = useState(false);
  const options = [t('全部资格', 'All grants'), t('已绑定', 'Bound'), t('未绑定', 'Unbound'), t('已暂停', 'Paused')];
  const batchRows = data.batches.find((b) => b.name === batch)?.ids;
  const term = query.trim().toLowerCase();
  const rows = data.grants
    .filter(
      (g) =>
        (!batchRows || batchRows.includes(g.id)) &&
        (filter === 0 || (filter === 3 ? !g.active : g.active && (filter === 1 ? !!g.bindings.length : !g.bindings.length))) &&
        (g.id.includes(term) ||
          g.name?.toLowerCase().includes(term) ||
          String(g.entitlement.frame) === term.replace(/^#/, '') ||
          g.bindings.some((b) => b.bindingId.includes(term))),
    )
    .sort((a, b) => (batchRows ? batchRows.indexOf(a.id) - batchRows.indexOf(b.id) : 0));
  const current = rows.find((g) => g.id === selected);
  const active = data.grants.filter((g) => g.active);
  return (
    <>
      <div className="metrics">
        {[
          [options[0], data.grants.length],
          [options[1], active.filter((g) => g.bindings.length).length],
          [options[2], active.filter((g) => !g.bindings.length).length],
          [options[3], data.grants.length - active.length],
        ].map(([label, count], index) => (
          <button
            type="button"
            key={index}
            aria-pressed={index === filter}
            onClick={() => {
              setFilter(index);
              clearBatch();
            }}
          >
            <span>{label}</span>
            <strong>{count}</strong>
          </button>
        ))}
      </div>
      <div className="columns ledger">
        <section>
          <div className="tools">
            <Search value={query} set={setQuery} placeholder={t('资格 ID、绑定 ID、昵称或帧号', 'Grant, binding, name or frame')} />
            <SelectField
              label={t('状态', 'Status')}
              value={options[filter]!}
              options={options}
              onChange={(o) => setFilter(options.indexOf(o))}
            />
            <Button
              variant="secondary"
              aria-expanded={useKey}
              onClick={() => {
                setUseKey(!useKey);
                setKeyQuery('');
              }}
            >
              <Key />
              {t('按码查询', 'Key lookup')}
            </Button>
          </div>
          {useKey && (
            <form
              className="tools"
              onSubmit={(e) => {
                e.preventDefault();
                lookup(keyQuery);
                setKeyQuery('');
              }}
            >
              <Input
                autoComplete="off"
                type="password"
                required
                maxLength={80}
                aria-label={t('资格码或摘要', 'Key or digest')}
                placeholder={t('完整资格码或摘要', 'Grant key or digest')}
                value={keyQuery}
                onChange={(e) => setKeyQuery(e.currentTarget.value)}
              />
              <Button type="submit" variant="secondary">
                <MagnifyingGlass />
                {t('查询', 'Find')}
              </Button>
            </form>
          )}
          {batch && (
            <div className="tools">
              <code>{batch}</code>
              <Button variant="secondary" onClick={clearBatch}>
                {t('清除批次筛选', 'Clear batch')}
              </Button>
            </div>
          )}
          <Pages
            key={filter + query + batch}
            t={t}
            items={rows}
            empty={
              data.grants.length
                ? t('未查到匹配的资格。', 'No grants match your search.')
                : t('暂无资格。可在「批次与交付」生成首批资格码。', 'No grants yet. Create your first batch in Inventory.')
            }
          >
            {(list) => (
              <table>
                <thead>
                  <tr>
                    {batchRows && <th>{t('行号', 'Line')}</th>}
                    <th>{t('资格 ID', 'Grant ID')}</th>
                    <th>{t('身份', 'Roles')}</th>
                    <th>{t('帧号', 'Frame')}</th>
                    <th>{t('设备', 'Slots')}</th>
                    <th>{t('状态', 'Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((g) => (
                    <tr key={g.id} data-current={g.id === current?.id}>
                      {batchRows && <td>{batchRows.indexOf(g.id) + 1}</td>}
                      <td>
                        <Button title={g.id} variant="link" onClick={() => showGrant(g.id)}>
                          <code>{short(g.id)}</code>
                        </Button>
                        {g.name && <small className="block">{g.name}</small>}
                      </td>
                      <td>{roles(g, t)}</td>
                      <td>{g.entitlement.frame ?? '—'}</td>
                      <td>
                        {g.bindings.length} / {MAX_SUPPORTER_DEVICES}
                      </td>
                      <td className={g.active ? 'ok' : 'warn'}>{g.active ? t('可用', 'Active') : t('暂停', 'Paused')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Pages>
          <p className="foot">
            {t('绑定统计只计可用资格，未绑定不代表尚未售出。', 'Binding counts exclude paused grants. Unbound grants may already be sold.')}
          </p>
        </section>
        <section>
          <h2>{t('资格详情', 'Grant details')}</h2>
          {current ? (
            <Details key={current.id} {...props} grant={current} />
          ) : (
            <p className="empty">
              {t('点击资格 ID 查看设备、身份和售后操作。', 'Select a grant ID to see its devices, roles and actions.')}
            </p>
          )}
        </section>
      </div>
    </>
  );
}

function Details({ grant: g, t, data, ask }: Panel & { grant: Grant }) {
  const [target, setTarget] = useState('');
  const [device, setDevice] = useState('');
  const batch = data.batches.find((b) => b.ids.includes(g.id));
  const grantId = g.id;
  const binding = g.bindings.find((b) => b.bindingId === target);
  const canEdit = g.active && !data.frozen;
  function confirm(action: 'creator' | 'pause' | 'resume' | 'reset' | 'hide', title: string, description: string) {
    ask({ title, description, op: { action, grantId } });
  }
  return (
    <>
      <div className="tools">
        <Badge>{roles(g, t)}</Badge>
        {g.entitlement.frame && <code>#{g.entitlement.frame}</code>}
        <span className={g.active ? 'ok' : 'warn'}>{g.active ? t('可用', 'Active') : t('已暂停', 'Paused')}</span>
      </div>
      <CopyValue text={g.id} t={t} />
      <p>
        {t('签发于', 'Issued')} {when(g.issued, t)}
      </p>
      {batch && (
        <p>
          {t('批次', 'Batch')} <code>{short(batch.name.slice(6))}</code> · {t('第', 'Line ')}
          {batch.ids.indexOf(g.id) + 1}
          {t(' 行', '')}
        </p>
      )}
      {g.name && (
        <div className="tools">
          <strong>{g.name}</strong>
          <Button
            variant="secondary"
            disabled={data.frozen}
            onClick={() =>
              confirm('hide', t('匿名展示', 'Anonymize'), t('清除公开昵称，保留帧号。', 'Remove the public name and keep the frame.'))
            }
          >
            {t('匿名展示', 'Anonymize')}
          </Button>
        </div>
      )}
      <hr />
      <h3>
        {t('设备名额', 'Device slots')}{' '}
        <code>
          {g.bindings.length} / {MAX_SUPPORTER_DEVICES}
        </code>
      </h3>
      {g.bindings.length === 0 && <p>{t('尚未绑定设备。', 'No devices bound.')}</p>}
      {g.bindings.map((b) => (
        <div className="tools" key={b.bindingId}>
          <code title={b.bindingId}>
            {b.slot} · …{b.suffix}
          </code>
          <small>{short(b.bindingId)}</small>
          <Button
            variant="secondary"
            disabled={!canEdit}
            aria-pressed={b.bindingId === target}
            onClick={() => {
              setTarget(b.bindingId === target ? '' : b.bindingId);
              setDevice('');
            }}
          >
            <ArrowsLeftRight />
            {t('换绑', 'Replace')}
          </Button>
        </div>
      ))}
      {binding && canEdit && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            ask({
              title: t('更换设备', 'Replace device'),
              description:
                t(
                  '已核实持有人选择的旧设备。旧机已签发的离线凭证仍可使用。',
                  'Confirm the owner chose this slot. Existing offline activations remain valid.',
                ) +
                ' #' +
                binding.slot +
                ' · …' +
                binding.suffix,
              op: { action: 'replace', grantId, bindingId: binding.bindingId, deviceCode: device },
            });
            setDevice('');
          }}
        >
          <CopyValue text={binding.bindingId} t={t} />
          <Input
            required
            type="password"
            autoComplete="off"
            maxLength={80}
            aria-label={t('新设备码', 'New device code')}
            placeholder={t('新设备码 AM-D1.…', 'New device code AM-D1.…')}
            value={device}
            onChange={(e) => setDevice(e.currentTarget.value)}
          />
          <Button type="submit">{t('确认换绑', 'Replace device')}</Button>
        </form>
      )}
      <hr />
      <h3>{t('售后与身份', 'After-sales and roles')}</h3>
      <div className="tools">
        {!g.entitlement.roles.includes('creator') && (
          <Button
            disabled={!canEdit}
            variant="secondary"
            onClick={() =>
              confirm(
                'creator',
                t('追加创作者身份', 'Add creator role'),
                t(
                  '已核实创作者身份。保留现有设备，用户需在同机重新领取激活码。',
                  'Confirm eligibility. Devices stay bound. Ask the creator to reactivate.',
                ),
              )
            }
          >
            {t('追加创作者', 'Add creator')}
          </Button>
        )}
        <Button
          variant="secondary"
          disabled={!canEdit}
          onClick={() =>
            confirm(
              'reset',
              t('重置资格码', 'Reset grant key'),
              t(
                '旧资格码将永久失效，设备绑定保留。请只交付本次成功生成的 TXT。',
                'The old key will stop working permanently. Devices stay bound. Deliver only the newly confirmed TXT.',
              ),
            )
          }
        >
          {t('重置资格码', 'Reset key')}
        </Button>
        {g.active ? (
          <Button
            variant="destructive"
            disabled={data.frozen}
            onClick={() =>
              confirm(
                'pause',
                t('暂停发码', 'Pause issuance'),
                t(
                  '确认已核实退款或泄露。暂停会停止新发码，已签发的离线凭证仍有效。不会操作平台退款。',
                  'Confirm refund or leak details. Stops issuance. Existing offline activations remain valid. No platform refund is triggered.',
                ),
              )
            }
          >
            {t('退款 / 暂停', 'Refund / pause')}
          </Button>
        ) : (
          <Button
            disabled={data.frozen}
            variant="secondary"
            onClick={() =>
              confirm('resume', t('恢复发码', 'Resume issuance'), t('恢复此资格的后续发码。', 'Allow this grant to receive codes again.'))
            }
          >
            {t('恢复发码', 'Resume')}
          </Button>
        )}
      </div>
      <p>
        {t(
          '先核实持有人身份。设备尾号、昵称或订单号均不能单独作为凭据。',
          'Verify ownership first. A suffix, name or order ID alone is insufficient.',
        )}
      </p>
    </>
  );
}
