// 拼装原版结构（K4，docs/structures.md 第 14 节）：选一种用模板池拼起来的原版结构（试炼密室、村庄……），填种子和深度，
// 主进程按用户游戏 jar 里的模板池离线拼好、存进结构库，这里显示统计，点“打开”在编辑器里打开结果。
// 同一版 jar、同一个种子和深度，结果每次都一样。原来的单零件选择（结构控件里的原版结构）和整房导入照旧。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssembleResult, VanillaPools } from '../../../shared/structures';

type Done = Extract<AssembleResult, { ok: true }> & { ms: number };
const PREFERRED = 'minecraft:trial_chambers';

/** 深度输入：空着是用结构文件自己的深度；否则 0–32 的整数（不合法为 undefined） */
export function parseDepth(text: string): number | null | undefined {
  const s = text.trim();
  if (s === '') return null;
  if (!/^\d{1,2}$/.test(s)) return undefined;
  const n = Number(s);
  return n <= 32 ? n : undefined;
}

/** 种子：去掉首尾空白后 1–64 个字、没有控制字符（主进程同样校验）；不合法为 null */
export function parseSeed(text: string): string | null {
  const s = text.trim();
  return s.length >= 1 && s.length <= 64 && !/\p{Cc}/u.test(s) ? s : null;
}

export function AssembleDialog({ open, onOpenChange, onOpen }: { open: boolean; onOpenChange(open: boolean): void; onOpen(id: string): void }) {
  const { t } = useTranslation();
  const api = window.allay.structures;
  const supported = typeof api.vanillaPools === 'function' && typeof api.assemble === 'function';
  const [pools, setPools] = useState<VanillaPools | null>(null);
  const [loading, setLoading] = useState(false);
  const [structure, setStructure] = useState('');
  const [seed, setSeed] = useState('1');
  const [depth, setDepth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    if (!open || !supported) return;
    let alive = true;
    setLoading(true);
    setError(null);
    void api.vanillaPools!()
      .then((p) => {
        if (!alive) return;
        setPools(p);
        setStructure((cur) => (p.structures.some((s) => s.id === cur) ? cur : (p.structures.find((s) => s.id === PREFERRED) ?? p.structures[0])?.id ?? ''));
      })
      .catch(() => alive && setError('corrupt'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [open, supported, api]);

  const def = pools?.structures.find((s) => s.id === structure) ?? null;
  const depthValue = parseDepth(depth);
  const seedValue = parseSeed(seed);
  const canRun = supported && !busy && def !== null && depthValue !== undefined && seedValue !== null;

  const run = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || !def || seedValue === null || depthValue === undefined) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const t0 = performance.now();
    try {
      const r = await api.assemble!({ structure: def.id, seed: seedValue, ...(depthValue !== null ? { depth: depthValue } : {}) });
      if (r.ok) setDone({ ...r, ms: Math.round(performance.now() - t0) });
      else setError(r.error);
    } catch {
      setError('corrupt');
    } finally {
      setBusy(false);
    }
  };

  const shortName = (id: string) => id.replace(/^minecraft:/, '');
  const noVanilla = pools !== null && pools.version === null;
  const empty = pools !== null && pools.version !== null && pools.structures.length === 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="w-[28rem]" data-testid="structure-assemble">
        <DialogTitle>{t('structureEditor.assemble.title')}</DialogTitle>
        <DialogDescription>{t('structureEditor.assemble.hint')}</DialogDescription>
        {!supported && <p className="text-sm text-fg-muted">{t('structureEditor.assemble.notAvailable')}</p>}
        {supported && loading && <p className="text-sm text-fg-muted">{t('structureEditor.assemble.loading')}</p>}
        {noVanilla && <p className="text-sm text-fg-muted" data-testid="structure-assemble-no-vanilla">{t('structureEditor.assemble.errors.no-vanilla')}</p>}
        {empty && <p className="text-sm text-fg-muted">{t('structureEditor.assemble.empty', { version: pools.version })}</p>}
        {supported && pools && pools.structures.length > 0 && (
          <form onSubmit={(e) => void run(e)} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs text-fg-muted">
              {t('structureEditor.assemble.structure')}
              <Select value={structure} onValueChange={(v) => {
                  if (typeof v !== 'string') return;
                  setStructure(v);
                  setDone(null);
                }} disabled={busy}>
                <SelectTrigger aria-label={t('structureEditor.assemble.structure')} data-testid="structure-assemble-structure" className="w-full">
                  <SelectValue>{(v: unknown) => <span className="truncate">{shortName(String(v))}</span>}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {pools.structures.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      <span className="truncate">{shortName(s.id)}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <div className="flex gap-3">
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-fg-muted">
                {t('structureEditor.assemble.seed')}
                <Input value={seed} maxLength={64} disabled={busy} onChange={(e) => {
                    setSeed(e.currentTarget.value);
                    setDone(null);
                  }} aria-invalid={seedValue === null} data-testid="structure-assemble-seed" />
              </label>
              <label className="flex w-28 flex-col gap-1 text-xs text-fg-muted">
                {t('structureEditor.assemble.depth')}
                <Input
                  value={depth}
                  inputMode="numeric"
                  placeholder={def ? String(def.depth) : ''}
                  disabled={busy}
                  onChange={(e) => {
                    setDepth(e.currentTarget.value);
                    setDone(null);
                  }}
                  aria-invalid={depthValue === undefined}
                  data-testid="structure-assemble-depth"
                />
              </label>
            </div>
            <p className="text-xs text-fg-subtle">{t('structureEditor.assemble.seedHint', { depth: def?.depth ?? 0 })}</p>
            {busy && <p className="text-sm text-fg-muted" data-testid="structure-assemble-busy">{t('structureEditor.assemble.running')}</p>}
            {error && <p className="text-sm text-destructive" data-testid="structure-assemble-error">{t(`structureEditor.assemble.errors.${error}`)}</p>}
            {done && (
              <p className="text-sm" data-testid="structure-assemble-done" data-id={done.structure.id} data-ms={done.ms} data-pieces={done.stats.pieces}>
                {t('structureEditor.assemble.done', {
                  pieces: done.stats.pieces,
                  x: done.structure.size[0],
                  y: done.structure.size[1],
                  z: done.structure.size[2],
                  solid: done.structure.solid,
                  seconds: (done.ms / 1000).toFixed(1),
                })}
                {done.stats.skippedElements + done.stats.skippedProcessors > 0 && (
                  <span className="block text-xs text-fg-subtle">{t('structureEditor.assemble.skipped', { elements: done.stats.skippedElements, processors: done.stats.skippedProcessors })}</span>
                )}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
                {t('structureEditor.assemble.close')}
              </Button>
              {done ? (
                <Button type="button" onClick={() => onOpen(done.structure.id)} data-testid="structure-assemble-open">
                  {t('structureEditor.assemble.open')}
                </Button>
              ) : (
                <Button type="submit" disabled={!canRun} data-testid="structure-assemble-run">
                  {t('structureEditor.assemble.run')}
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
