import { useRef, useState } from 'react';
import { Copy } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { Textarea } from '@allay/ui/components/misc';
import { usePrefs } from '../prefs';
import { messages } from './messages';

export function CopyCode({ code, label, id }: { code: string; label: string; id?: string }) {
  const t = messages[usePrefs().language];
  const [status, setStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const ref = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus('copied');
    } catch {
      ref.current?.focus();
      ref.current?.select();
      setStatus('fallback');
    }
  }
  return (
    <div className="ac-copy">
      <Textarea
        id={id}
        aria-label={label}
        ref={ref}
        rows={code.length > 80 ? 4 : 2}
        readOnly
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => e.target.select()}
        value={code}
      />
      <Button type="button" className="ac-button" onClick={() => void copy()}>
        <Copy size={18} />
        {status === 'copied' ? t.copied : label}
      </Button>
      {status === 'fallback' && <p role="status">{t.fallback}</p>}
    </div>
  );
}
