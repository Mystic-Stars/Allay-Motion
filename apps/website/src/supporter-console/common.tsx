import { useState, type ReactNode } from 'react';
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Select, SelectValue, SelectTrigger, SelectItem, SelectContent } from '@allay/ui/components/select';
import { Check, Copy, Warning } from '@phosphor-icons/react';
import type { Grant, Role, Snapshot, Operation } from '../../../../scripts/supporter-console/protocol';

export type T = (zh: string, en: string) => string;
export type Task = { title: string; description: string; op: Operation };
export interface Panel {
  t: T;
  data: Snapshot;
  ask: (task: Task) => void;
  showGrant: (id: string) => void;
}

export const roleName = (role: Role, t: T) =>
  ({
    creator: t('创作者', 'Creator'),
    supporter: t('赞助者', 'Supporter'),
    gift: t('赠礼', 'Gift'),
  })[role];
export const roles = (g: Grant, t: T) => g.entitlement.roles.map((r) => roleName(r, t)).join(' / ');
export const when = (time: number | null, t: T) =>
  time ? new Date(time).toLocaleString(t('zh-CN', 'en-GB'), { dateStyle: 'short', timeStyle: 'short', hour12: false }) : '—';
export const short = (id: string) => id.slice(0, 8) + '…' + id.slice(-6);

export function SelectField<S extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: S;
  options: readonly S[];
  onChange: (value: S) => void;
}) {
  return (
    <Select
      items={options.map((item) => ({ label: item, value: item }))}
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v);
      }}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function CopyValue({ text, t }: { text: string; t: T }) {
  const [state, setState] = useState<'ok' | 'failed'>();
  return (
    <span className="copy">
      <code>{text}</code>
      <Button
        variant="ghost"
        size="icon-sm"
        title={t('复制', 'Copy')}
        aria-label={t('复制', 'Copy')}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setState('ok');
          } catch {
            setState('failed');
          }
          setTimeout(() => setState(undefined), 1800);
        }}
      >
        {state === 'failed' ? <Warning /> : state === 'ok' ? <Check /> : <Copy />}
      </Button>
      {state === 'failed' && <small role="alert">{t('请手动复制', 'Copy manually')}</small>}
    </span>
  );
}

export function Pages<TItem>({
  t,
  items,
  children,
  empty,
}: {
  t: T;
  items: TItem[];
  children: (rows: TItem[]) => ReactNode;
  empty: string;
}) {
  const [index, setIndex] = useState(0);
  const size = 15;
  const pages = Math.ceil(items.length / size);
  if (!items.length) return <p className="empty">{empty}</p>;
  const page = Math.min(index, pages - 1);
  return (
    <>
      <div className="scroll">{children(items.slice(page * size, page * size + size))}</div>
      {pages > 1 && (
        <footer className="tools end">
          <code>
            {page + 1} / {pages}
          </code>
          <Button variant="secondary" disabled={!page} onClick={() => setIndex(page - 1)}>
            {t('上一页', 'Previous')}
          </Button>
          <Button variant="secondary" disabled={page === pages - 1} onClick={() => setIndex(page + 1)}>
            {t('下一页', 'Next')}
          </Button>
        </footer>
      )}
    </>
  );
}

export function Search({ value, set, placeholder }: { value: string; set: (value: string) => void; placeholder: string }) {
  return (
    <Input
      type="search"
      autoComplete="off"
      className="search"
      aria-label={placeholder}
      placeholder={placeholder}
      value={value}
      onChange={(e) => set(e.currentTarget.value)}
    />
  );
}

export function errorText(error: unknown, t: T) {
  const messages: Record<string, string> = {
    unauthorized: t(
      '会话已失效。请重新打开终端中的完整地址，或重启管理台。',
      'Session expired. Reopen the full terminal link or restart the console.',
    ),
    key_unavailable: t(
      '无法读取本环境的管理密钥，请检查 admin.pem 和目录权限。',
      'Check admin.pem and directory permissions for this environment.',
    ),
    not_found: t('未找到对应记录，请刷新并核对。', 'Record not found. Refresh and check the details.'),
    invalid_request: t('输入格式不正确，请核对码、编号或备注。', 'Check code format, number or note.'),
    invalid_key: t('请粘贴完整资格码或 Base64URL 摘要。', 'Paste the full key or its Base64URL digest.'),
    invalid_device: t('设备码或校验段有误。', 'Invalid device code or checksum.'),
    invalid_claim: t('认领码无效、已使用或已过期。', 'Invalid, used or expired claim code.'),
    frame_taken: t('帧号已有人使用，请改选。', 'This frame is taken. Choose another.'),
    inactive: t('资格已经暂停，请先核对。', 'This grant is paused. Check its status first.'),
    expired: t('请求已过期，请校准系统时间。', 'Request expired. Check the system clock.'),
    forbidden: t('签名未通过，请核对当前环境与管理密钥。', 'Signature rejected. Check environment and admin key.'),
    conflict: t('这项申请已更新，请刷新。', 'This application has changed. Refresh the list.'),
    stale: t('绑定已变化，请刷新后重新选择。', 'The binding changed. Refresh and select it again.'),
    pending: t('批次已保留。刷新后请重试原批次，切勿重新建码。', 'Batch saved. Refresh and retry the same batch. Do not create another.'),
    exists: t('已有交付文件。请勿重复导入。', 'Delivery file already exists. Do not import twice.'),
    invalid_file: t('本机文件异常，已停止操作。', 'Local file check failed. Operation stopped.'),
    uncertain_reset: t(
      '重置结果不明确。请核对 reset JSON 和最新台账，切勿交付未确认的码。',
      'Reset unconfirmed. Compare the reset JSON against a fresh ledger backup before delivery.',
    ),
    busy: t('正在处理另一项操作。', 'Another operation is in progress.'),
    rate_limited: t('请求过多，请稍后重试。', 'Too many requests. Try again later.'),
  };
  return error instanceof Error && Object.hasOwn(messages, error.message)
    ? messages[error.message]!
    : t(
        '无法确认操作结果。请检查本机服务、网络与目录权限，刷新台账后再操作。',
        'Result unconfirmed. Check the console, network and file permissions, then refresh.',
      );
}
