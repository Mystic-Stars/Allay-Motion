import { useRef, useState } from 'react';
import { DownloadSimple, UploadSimple } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { z } from 'zod';
import { DigestSchema } from '../../../../desktop/src/shared/supporters';
import { ACTIVATION_URL } from '../../../../desktop/src/shared/supporter-links';
import { usePrefs } from '../prefs';
import { messages } from './messages';

export const Grant = z.string().trim().length(49).startsWith('AM-K1.').refine((s) => DigestSchema.safeParse(s.slice(6)).success);
const MAGIC = 'AM-BACKUP-1';

export function DownloadBackup({ grant, device, activation, claim, onRequest }: {
  grant: string; device?: string; activation?: string; claim?: string | undefined; onRequest?: () => void;
}) {
  const t = messages[usePrefs().language];
  const [status, setStatus] = useState<'idle' | 'requested' | 'failed'>('idle');
  function download() {
    // 只响应用户点击。明文凭据绝不放进文件名、网页存储或请求地址。
    const lines = [MAGIC, t.privateFile, ACTIVATION_URL, '', activation ? t.key : t.receipt, grant];
    if (device && activation) lines.push('', t.device, device, '', t.activationCode, activation);
    if (claim) lines.push('', t.claimCode, claim, t.claimInfo);
    lines.push('', activation ? t.recover : t.receiptHelp);
    try {
      const file = new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = activation ? 'activation-backup.txt' : 'creator-receipt.txt';
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      link.click();
      setStatus('requested');
      onRequest?.();
    } catch {
      setStatus('failed');
    }
  }
  return (
    <div className="ac-backup">
      <Button type="button" variant="secondary" className="ac-secondary" data-testid={activation ? 'download-backup' : 'download-receipt'} onClick={download}>
        <DownloadSimple size={18} />{activation ? t.download : t.downloadReceipt}
      </Button>
      <p>{activation ? t.fileHint : t.privateFile}</p>
      {status === 'requested' && <p role="status">{t.checkDownload}</p>}
      {status === 'failed' && <p role="alert" className="ac-error">{t.downloadFailed}</p>}
    </div>
  );
}

export function ImportBackup({ id, disabled, fill }: { id: string; disabled: boolean; fill: (value: string) => void }) {
  const t = messages[usePrefs().language];
  const ref = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'idle' | 'reading' | 'error'>('idle');
  async function read(file: File) {
    setStatus('reading');
    try {
      if (file.size > 16384) throw Error();
      const rows = (await file.text()).trim().split(/\r?\n/);
      const keys = rows.filter((line) => line.startsWith('AM-K1.'));
      if (rows[0] !== MAGIC || keys.length !== 1) throw Error();
      // 只提取资格码，不信任备份里的网址、旧设备、激活码或其它字段。
      const key = Grant.parse(keys[0]);
      if (ref.current && !ref.current.disabled) fill(key);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }
  return (
    <div className="ac-import">
      <input type="file" hidden id={id} ref={ref} disabled={disabled} accept=".txt,text/plain" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void read(file);
      }} />
      <Button variant="link" type="button" disabled={disabled || status === 'reading'} onClick={() => ref.current?.click()}>
        <UploadSimple size={16} />{t.import}
      </Button>
      {status === 'error' && <p className="ac-error" role="alert">{t.badBackup}</p>}
    </div>
  );
}
