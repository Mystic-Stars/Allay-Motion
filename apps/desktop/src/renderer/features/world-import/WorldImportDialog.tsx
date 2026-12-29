// 从存档导入（docs/structures.md 第 15 节）：选存档 → 选维度 → 在俯视图上框、或直接填两个角 → 看方块清单 → 存成结构。
import { CornersOut, FileZip, FolderOpen, Hand, MagnifyingGlassMinus, MagnifyingGlassPlus, Selection } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { BlockReportList } from '@allay/ui/editor';
import { Input, Spinner, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { boxSize, type BiomePreset, type BlockReport } from '@allay/assets';
import { useProjectStore } from '../../stores/projectStore';
import { reportBlocks } from '../../engine-host/structure-client';
import { MAX_STRUCTURE_AXIS, MAX_STRUCTURE_VOLUME, overLimit, type OpenWorldResult, type WorldBoxRequest, type WorldSummary } from '../../../shared/worlds';
import { blockName } from '../structure-editor/blocks';
import { useGameLangTables } from '../structure-editor/item-names';
import { notifyStructureSaved } from '../structure-editor/shared-state';
import { finishWorldImport, useWorldImport } from './store';
import { boxOf, countByName, FIELDS, parseCoordinate, startAt, zoomAt, type Field, type Fields, type MapView } from './view';
import { WorldMap } from './WorldMap';
import { WorldEnvironment } from './WorldEnvironment';
import { worldClimate } from './environment';

type World = Extract<OpenWorldResult, { ok: true }>;
const EMPTY: Fields = { x1: '', x2: '', y1: '-64', y2: '319', z1: '', z2: '' };
/** 清单里最多列这么多种，其余写个总数 */
const LISTED = 200;

function useDebounced<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return late;
}

export function WorldImportHost() {
  return useWorldImport((s) => s.open) ? <WorldImportDialog /> : null;
}

function WorldImportDialog() {
  const { t, i18n } = useTranslation();
  const api = window.allay.worlds;
  const tables = useGameLangTables();
  const zh = i18n.language.startsWith('zh');
  // 语言表里只有原版方块；模组的写 ID 里的名字
  const nameOf = (id: string) => (id.startsWith('minecraft:') ? blockName(id, tables?.[zh ? 'zh' : 'en'] ?? null, zh ? 'zh-CN' : 'en', tables?.[zh ? 'en' : 'zh'] ?? null) : id.slice(id.indexOf(':') + 1));
  const [world, setWorld] = useState<World | null>(null);
  const [save, setSave] = useState(0);
  const [dimension, setDimension] = useState(0);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [view, setView] = useState<MapView>({ x: 0, z: 0, scale: 1 });
  const [tool, setTool] = useState<'box' | 'pan'>('box');
  const [busy, setBusy] = useState<'open' | 'inspect' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<{ key: string; request: WorldBoxRequest; summary: WorldSummary; report: BlockReport } | null>(null);
  const [name, setName] = useState('');
  const [tint, setTint] = useState<BiomePreset>();
  const [sync, setSync] = useState(false);

  // 关掉对话框就关掉存档，不占着文件
  const current = useRef<string | null>(null);
  current.current = world?.world ?? null;
  useEffect(() => () => void (current.current && window.allay.worlds?.close(current.current)), []);

  const dim = world?.saves[save]?.dimensions[dimension];
  const box = useMemo(() => boxOf(fields), [fields]);
  const size = box && boxSize(box);
  const over = size && overLimit(size);
  const request: WorldBoxRequest | null = world && box ? { world: world.world, save, dimension, min: box.min, max: box.max } : null;
  const key = JSON.stringify(request);
  const result = checked?.key === key ? checked : null;

  const heights = [parseCoordinate(fields.y1), parseCoordinate(fields.y2)].map((v, i) => Math.min(2047, Math.max(-2048, v ?? [-64, 319][i]!)));
  const range = useDebounced(`${Math.min(...heights)},${Math.max(...heights)}`, 400);
  const [minY, maxY] = range.split(',').map(Number) as [number, number];
  const place = world?.world;
  const load = useCallback((x: number, z: number) => window.allay.worlds!.tile({ world: place!, save, dimension, x, z, minY, maxY }), [place, save, dimension, minY, maxY]);

  const show = (w: World, s: number, d: number) => {
    setTint(undefined);
    setSync(false);
    setSave(s);
    setDimension(d);
    const target = w.saves[s]!.dimensions[d]!;
    const [x, z] = startAt(target.id === 'minecraft:overworld' ? w.saves[s]!.spawn : null, target.regions);
    setView({ x, z, scale: 1 });
    setFields((f) => ({ ...f, x1: '', x2: '', z1: '', z2: '' }));
    setChecked(null);
    setError(null);
  };
  const open = async (kind: 'folder' | 'zip') => {
    setBusy('open');
    setError(null);
    const r = await api!.open(kind).catch(() => null);
    setBusy(null);
    if (r && 'canceled' in r) return;
    if (!r?.ok) {
      setWorld(null);
      setError(t(`worldImport.openError.${r ? r.error : 'damaged'}`));
      return;
    }
    setWorld(r);
    setName(r.saves[0]!.name);
    show(r, 0, 0);
  };
  const failed = (reason: 'too-large' | 'closed' | 'failed') => setError(t(`worldImport.error.${reason}`));
  const inspect = async () => {
    if (!request || over) return;
    setBusy('inspect');
    setError(null);
    try {
      const summary = await api!.inspect(request);
      if (!summary.ok) return failed(summary.error);
      const report = await reportBlocks(summary.states.map((s) => s.state), summary.states.map((s) => s.count));
      setChecked({ key, request, summary, report });
    } catch {
      failed('failed');
    } finally {
      setBusy(null);
    }
  };
  const run = async () => {
    if (!result || !name.trim()) return;
    const project = useProjectStore.getState();
    const patch = sync && world && dim ? worldClimate(world.saves[save]!, dim.id, result.summary, tint) : null;
    setBusy('import');
    setError(null);
    const r = await api!.import(tint ? { ...result.request, tint } : result.request, name.trim()).catch(() => ({ ok: false, error: 'failed' }) as const);
    setBusy(null);
    if (!r.ok) return failed(r.error);
    if (patch && project.template === useProjectStore.getState().template && project.revision === useProjectStore.getState().revision) project.patchShader(patch);
    notifyStructureSaved();
    finishWorldImport(r.structure.id);
  };

  const field = (f: Field) => (
    <Input
      key={f}
      value={fields[f]}
      inputMode="numeric"
      className="num h-7 min-w-0"
      aria-label={t(`worldImport.fields.${f}`)}
      aria-invalid={fields[f] !== '' && parseCoordinate(fields[f]) === null}
      onChange={(e) => {
        const v = e.currentTarget.value;
        setFields((s) => ({ ...s, [f]: v }));
      }}
      data-testid={`world-${f}`}
    />
  );
  const list = (rows: { name: string; count: number }[], testId: string) => (
    <ul className="flex flex-col gap-0.5" data-testid={testId}>
      {rows.slice(0, LISTED).map((r) => (
        <li key={r.name} className="flex justify-between gap-2" title={r.name}>
          <span className="truncate">
            {nameOf(r.name)}
            {!r.name.startsWith('minecraft:') && <span className="text-fg-subtle"> {r.name.split(':', 1)[0]}</span>}
          </span>
          <span className="num shrink-0 text-fg-muted">{r.count.toLocaleString()}</span>
        </li>
      ))}
      {rows.length > LISTED && <li className="text-fg-subtle">{t('worldImport.more', { count: rows.length - LISTED })}</li>}
    </ul>
  );
  const kinds = useMemo(() => (result ? countByName(result.summary.states) : []), [result]);

  return (
    <Dialog open onOpenChange={(o) => !o && busy !== 'import' && finishWorldImport(null)}>
      <DialogContent className={world ? 'h-[46rem] w-[72rem]' : 'w-[30rem]'} closeLabel={t('worldImport.close')} data-testid="world-import">
        <DialogTitle>{t('worldImport.title')}</DialogTitle>
        <DialogDescription>{t('worldImport.hint')}</DialogDescription>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void open('folder')} data-testid="world-open-folder">
            <FolderOpen />
            {t('worldImport.openFolder')}
          </Button>
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void open('zip')} data-testid="world-open-zip">
            <FileZip />
            {t('worldImport.openZip')}
          </Button>
          {busy === 'open' && <Spinner label={t('worldImport.opening')} />}
          {world && (
            <>
              <Select value={String(save)} onValueChange={(v) => { show(world, Number(v), 0); setName(world.saves[Number(v)]!.name); }}>
                <SelectTrigger aria-label={t('worldImport.save')} className="max-w-72" data-testid="world-save">
                  <SelectValue>{(v: unknown) => <span className="truncate">{world.saves[Number(v)]?.name}</span>}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {world.saves.map((s, i) => (
                    <SelectItem key={i} value={String(i)}>
                      <span className="truncate">{s.name}</span>
                      {s.version && <span className="text-fg-subtle"> {s.version}</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={String(dimension)} onValueChange={(v) => show(world, save, Number(v))}>
                <SelectTrigger aria-label={t('worldImport.dimension')} className="max-w-72" data-testid="world-dimension">
                  <SelectValue>{(v: unknown) => <span className="truncate">{dimensionName(world.saves[save]?.dimensions[Number(v)]?.id ?? '', t)}</span>}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {world.saves[save]!.dimensions.map((d, i) => (
                    <SelectItem key={d.id} value={String(i)}>
                      <span className="truncate">{dimensionName(d.id, t)}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
        </div>
        {world && dim && (
          <div className="flex min-h-0 flex-1 gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-center gap-1">
                <ToggleGroup value={[tool]} onValueChange={(v) => v[0] && setTool(v[0] as 'box' | 'pan')} aria-label={t('worldImport.tool')}>
                  <ToggleGroupItem value="box" data-testid="world-tool-box">
                    <Selection />
                    {t('worldImport.toolBox')}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="pan" data-testid="world-tool-pan">
                    <Hand />
                    {t('worldImport.toolPan')}
                  </ToggleGroupItem>
                </ToggleGroup>
                <span className="flex-1" />
                <Button size="icon-sm" variant="ghost" aria-label={t('worldImport.zoomOutButton')} title={t('worldImport.zoomOutButton')} onClick={() => setView((v) => zoomAt(v, 0, 0, 0, 0, 0.5))}>
                  <MagnifyingGlassMinus />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={t('worldImport.zoomInButton')} title={t('worldImport.zoomInButton')} onClick={() => setView((v) => zoomAt(v, 0, 0, 0, 0, 2))}>
                  <MagnifyingGlassPlus />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={!box}
                  aria-label={t('worldImport.fit')}
                  title={t('worldImport.fit')}
                  onClick={() => box && size && setView({ x: box.min[0] + size[0] / 2, z: box.min[2] + size[2] / 2, scale: Math.min(8, Math.max(0.25, 640 / Math.max(size[0], size[2]))) })}
                  data-testid="world-fit"
                >
                  <CornersOut />
                </Button>
              </div>
              <WorldMap
                key={`${world.world}|${save}|${dimension}|${range}`}
                dimension={dim}
                minY={minY}
                maxY={maxY}
                box={box}
                view={view}
                panning={tool === 'pan'}
                onView={setView}
                onPick={(x1, z1, x2, z2) => setFields((f) => ({ ...f, x1: String(Math.min(x1, x2)), x2: String(Math.max(x1, x2)), z1: String(Math.min(z1, z2)), z2: String(Math.max(z1, z2)) }))}
                load={load}
              />
            </div>
            <div className="flex w-72 shrink-0 flex-col gap-3">
              <div className="grid grid-cols-[1rem_1fr_1fr] items-center gap-x-2 gap-y-1.5">
                <span />
                <span className="text-xs text-fg-muted">{t('worldImport.from')}</span>
                <span className="text-xs text-fg-muted">{t('worldImport.to')}</span>
                {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                  <div key={axis} className="contents">
                    <span className="text-xs text-fg-muted">{axis}</span>
                    {field(FIELDS[i * 2]!)}
                    {field(FIELDS[i * 2 + 1]!)}
                  </div>
                ))}
              </div>
              <p className="text-xs text-fg-subtle">{t('worldImport.heightHint')}</p>
              {size && (
                <p className="text-xs text-fg-muted" data-testid="world-size">
                  {t('worldImport.size', { x: size[0], y: size[1], z: size[2] })}
                </p>
              )}
              {over && size && (
                <p className="text-xs text-destructive" data-testid="world-over">
                  {over.axes.length > 0 && t('worldImport.overAxis', { axes: over.axes.map((a) => a.toUpperCase()).join(t('worldImport.axisJoin')), max: MAX_STRUCTURE_AXIS, over: Math.max(...size) - MAX_STRUCTURE_AXIS })}
                  {over.volume > MAX_STRUCTURE_VOLUME && t('worldImport.overVolume', { volume: over.volume.toLocaleString(), max: MAX_STRUCTURE_VOLUME.toLocaleString(), over: (over.volume - MAX_STRUCTURE_VOLUME).toLocaleString() })}
                </p>
              )}
              {!result && (
                <Button disabled={!request || !!over || !!busy} onClick={() => void inspect()} data-testid="world-inspect">
                  {busy === 'inspect' && <Spinner />}
                  {t(busy === 'inspect' ? 'worldImport.inspecting' : 'worldImport.inspect')}
                </Button>
              )}
              {result && (
                <p className="text-sm" data-testid="world-total">
                  {t('worldImport.total', { kinds: kinds.length, blocks: result.summary.solid.toLocaleString() })}
                </p>
              )}
              {result && (
                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1 text-xs" tabIndex={0} role="region" aria-label={t('worldImport.blocks')} data-testid="world-summary">
                  <WorldEnvironment save={world.saves[save]!} dimension={dim.id} summary={result.summary} tint={tint} sync={sync} onTint={setTint} onSync={setSync} />
                  {(result.report.problems.length > 0 || result.report.untinted.length > 0) && (
                    <section className="flex flex-col gap-1 rounded-md bg-control p-2" data-testid="world-unsupported">
                      {result.report.problems.length > 0 && (
                        <>
                          <p className="text-warning">{t('worldImport.unsupported', { kinds: result.report.problems.length, blocks: result.report.problems.reduce((n, r) => n + r.count, 0).toLocaleString() })}</p>
                          <p className="text-fg-subtle">{t('worldImport.unsupportedHint')}</p>
                        </>
                      )}
                      <BlockReportList report={result.report} />
                    </section>
                  )}
                  {result.summary.bad.length > 0 && (
                    <section className="flex flex-col gap-1 rounded-md bg-control p-2" data-testid="world-bad">
                      <p className="text-warning">{t('worldImport.bad', { chunks: result.summary.bad.length })}</p>
                      {result.summary.bad.slice(0, LISTED).map((c) => (
                        <p key={`${c.x},${c.z}`}>{t('worldImport.badChunk', { cx: c.x, cz: c.z, x: c.x * 16, z: c.z * 16, reason: t(`worldImport.badReason.${c.reason}`) })}</p>
                      ))}
                      {result.summary.bad.length > LISTED && <p className="text-fg-subtle">{t('worldImport.more', { count: result.summary.bad.length - LISTED })}</p>}
                    </section>
                  )}
                  {result.summary.missing > 0 && <p className="text-fg-muted">{t('worldImport.missing', { chunks: result.summary.missing, total: result.summary.chunks })}</p>}
                  {result.summary.unknown > 0 && <p className="text-warning">{t('worldImport.unknown', { blocks: result.summary.unknown.toLocaleString() })}</p>}
                  {result.summary.hidden.length > 0 && (
                    <section className="flex flex-col gap-1">
                      <p className="text-fg-muted">{t('worldImport.hidden')}</p>
                      {list(result.summary.hidden, 'world-hidden')}
                    </section>
                  )}
                  <section className="flex flex-col gap-1">
                    <p className="text-fg-muted">{t('worldImport.all')}</p>
                    {list(kinds, 'world-blocks')}
                  </section>
                </div>
              )}
            </div>
          </div>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert" data-testid="world-error">
            {error}
          </p>
        )}
        {world && (
          <DialogFooter className="items-center">
            {result && (
              <>
                <span className="mr-auto text-xs text-fg-subtle">{t('worldImport.leftOut')}</span>
                <Input value={name} maxLength={200} aria-label={t('worldImport.name')} placeholder={t('worldImport.name')} className="w-56" onChange={(e) => setName(e.currentTarget.value)} data-testid="world-name" />
              </>
            )}
            <Button variant="ghost" disabled={busy === 'import'} onClick={() => finishWorldImport(null)}>
              {t('worldImport.cancel')}
            </Button>
            <Button disabled={!result || result.summary.solid === 0 || !name.trim() || !!busy} onClick={() => void run()} data-testid="world-run">
              {busy === 'import' && <Spinner />}
              {t('worldImport.import')}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function dimensionName(id: string, t: (key: string) => string): string {
  const known = { 'minecraft:overworld': 'overworld', 'minecraft:the_nether': 'nether', 'minecraft:the_end': 'end' }[id];
  return known ? t(`worldImport.dimensions.${known}`) : id;
}
