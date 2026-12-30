import { Badge, Input, Spinner, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Button } from '@allay/ui/components/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { Switch } from '@allay/ui/components/switch';
import { ColorField, ScrubNumberField } from '@allay/ui/editor';
import { ICON, ICON_WEIGHT } from '@allay/ui/lib/icons';
import type { ShaderPackInfo, ShaderSettings } from '@allay/template-sdk';
import { ArrowClockwise, CaretRight, SunHorizon, Warning } from '@phosphor-icons/react';
import { cn } from '@allay/ui/lib/utils';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { previewEngine } from '../preview/previewEngine';
import { useProjectStore } from '../../stores/projectStore';
import { useShaderStore, type ShaderOptionsInfo } from '../../stores/shaderStore';
import { useTransportStore } from '../../stores/transportStore';
import { ShaderIssue } from './ShaderIssue';
import { ClimateSection } from './ClimateSection';
import { OTHER_SCREEN, screenOptions, screenPaths, screenTree, searchOptions, shaderLabels, type ScreenNode, type ShaderLabels } from './optionLabels';
import {
  applyProfile,
  changedCount,
  DAY_TICKS,
  DEFAULT_LIGHT,
  DEFAULT_WORLD_TIME,
  EMPTY_SHADER,
  effectiveOptions,
  GAME_SPEED,
  isToggle,
  matchProfile,
  missingShaderPack,
  selectPack,
  setOption,
  sweepSegments,
  tickClock,
  TIME_PRESETS,
  wrapTick,
  type ShaderOptionDef,
} from './state';
import { useThrottledWrite } from './throttle';
import './sky.css';

// 光影面板（2026-12-15，第二版 2026-12-16）：顶栏“光影”弹层的内容。自上而下：总开关与说明、本机光影包、游戏时间、生效时段、
// 镜头里的方块光源、光影选项。设定是工程层级的（projectStore.shader），换模板时保持；这里不做下载入口。
// 第二版：光影包列表可用方向键选择；选项按光影包的 screen.* 分组、用包自带的 lang 文案；天色用独立的语义变量（sky.css）；
// 拖动游戏时间条、数值框和滑块时节流写工程；选项不再套一层内部滚动，分组默认收起，减少滚动。

const MAX_LIGHT_AXIS = 1e6;
type WorldTime = { start: number; speed: number };
type Interval = NonNullable<ShaderSettings['interval']>;
type Light = NonNullable<ShaderSettings['light']>;

function patchShader(patch: { [K in keyof ShaderSettings]?: ShaderSettings[K] | undefined }) {
  return useProjectStore.getState().patchShader(patch);
}

export function ShaderPanel() {
  const { t } = useTranslation();
  const shader = useProjectStore((s) => s.shader ?? EMPTY_SHADER);
  const packs = useShaderStore((s) => s.packs);
  const loading = useShaderStore((s) => s.loading);
  const failed = useShaderStore((s) => s.failed);

  useEffect(() => {
    if (useShaderStore.getState().packs === null) void useShaderStore.getState().refresh();
  }, []);

  const missing = missingShaderPack(shader, packs);
  const current = packs?.find((p) => p.id === shader.packId);
  const inactive = !shader.enabled || missing || !!current?.error;

  return (
    <div className="flex flex-col gap-2" data-testid="shader-panel">
      <div className="flex items-start gap-3">
        <p id="shader-scope" className="min-w-0 flex-1 text-xs leading-relaxed text-fg-muted">
          {shader.packId ? t('shaders.scope') : t('shaders.none')}
        </p>
        <Switch
          checked={shader.enabled}
          disabled={!shader.packId}
          aria-label={t('shaders.enable')}
          aria-describedby="shader-scope"
          data-testid="shader-enabled"
          className="mt-0.5"
          onCheckedChange={(enabled) => patchShader({ enabled })}
        />
      </div>

      <PackList packs={packs} shader={shader} missing={missing} loading={loading} failed={failed} />

      {inactive && (
        <p role="status" className="text-xs leading-relaxed text-fg-muted" data-testid="shader-needs-pack">
          {t('shaders.needsPack')}
        </p>
      )}
      <WorldTimeSection shader={shader} />
      <ClimateSection shader={shader} />
      {shader.packId && <SkySection shader={shader} />}
      <IntervalSection shader={shader} />
      <LightSection shader={shader} />
      {current && !current.error && <OptionsSection key={current.id} shader={shader} packId={current.id} />}
    </div>
  );
}

// ---- 本机光影包 ----

function PackList({ packs, shader, missing, loading, failed }: { packs: ShaderPackInfo[] | null; shader: ShaderSettings | undefined; missing: boolean; loading: boolean; failed: boolean }) {
  const { t } = useTranslation();
  const uid = useId();
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const rescan = async () => {
    const before = useProjectStore.getState().shader;
    const wasMissing = missing;
    const next = await useShaderStore.getState().refresh();
    // 重扫也要处理停用期间移除的包，避免下次启用时直接沿用旧程序。
    const now = useProjectStore.getState().shader;
    if (!next || !now?.packId || before?.packId !== now.packId) return;
    const missingNow = missingShaderPack(now, next);
    if (wasMissing !== missingNow || (now.enabled && !missingNow)) previewEngine.retry();
  };
  const choose = (pack: ShaderPackInfo) => useProjectStore.getState().setShader(selectPack(useProjectStore.getState().shader, pack));
  // 列表的错误只表示读取失败。高级阶段是否可用由引擎在选中后判断。
  const selectedIndex = packs?.findIndex((p) => p.id === shader?.packId) ?? -1;
  const selectable = (pack: ShaderPackInfo) => !pack.error;
  const focusIndex = selectedIndex >= 0 && !packs?.[selectedIndex]?.error ? selectedIndex : packs?.findIndex(selectable);

  // 单选组的键盘操作（WAI-ARIA radiogroup）：方向键在可选的光影包之间移动并选中，跳过读不了的，首尾相接；Home / End 到首尾
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, from: number) => {
    if (!packs || packs.length === 0) return;
    const n = packs.length;
    const find = (start: number, dir: 1 | -1): number => {
      for (let k = 0; k < n; k++) {
        const j = (((start + dir * k) % n) + n) % n;
        if (selectable(packs[j]!)) return j;
      }
      return -1;
    };
    let to: number;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') to = find(from + 1, 1);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') to = find(from - 1, -1);
    else if (e.key === 'Home') to = find(0, 1);
    else if (e.key === 'End') to = find(n - 1, -1);
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (to < 0) return;
    items.current[to]?.focus();
    if (packs[to]!.id !== shader?.packId) choose(packs[to]!);
  };

  return (
    <section className="flex flex-col gap-1.5 border-t border-divider pt-2" aria-labelledby="shader-packs-title" aria-busy={loading || undefined}>
      <div className="flex items-center gap-2">
        <h3 id="shader-packs-title" className="flex-1 font-medium">
          {t('shaders.packs.title')}
        </h3>
        <Button variant="ghost" size="sm" data-testid="shader-rescan" disabled={loading} onClick={() => void rescan()}>
          {loading ? <Spinner className="size-3.5" /> : <ArrowClockwise size={ICON.sm} aria-hidden="true" />}
          {loading ? t('shaders.packs.scanning') : t('shaders.packs.rescan')}
        </Button>
      </div>

      {missing && shader && (
        <div role="status" className="flex items-start gap-2 rounded-md bg-control px-2.5 py-2" data-testid="shader-missing">
          <Warning size={ICON.md} className="mt-px shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm" title={shader.name}>
              {shader.name}
            </p>
            <p className="text-xs leading-relaxed text-warning">{t('shaders.packs.missing', { name: shader.name })}</p>
          </div>
        </div>
      )}

      {failed && (
        <p role="status" className="text-xs text-warning">
          {t('shaders.packs.failed')}
        </p>
      )}

      {packs && packs.length === 0 && !failed && (
        <div className="rounded-md bg-well px-3 py-3" data-testid="shader-empty">
          <p className="font-medium">{t('shaders.packs.empty')}</p>
          <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t('shaders.packs.emptyHint')}</p>
        </div>
      )}

      {packs && packs.length > 0 && (
        <div role="radiogroup" aria-labelledby="shader-packs-title" className="flex max-h-44 flex-col gap-0.5 overflow-y-auto" data-testid="shader-pack-list">
          {packs.map((pack, i) => {
            const selected = i === selectedIndex;
            const disabled = !selectable(pack);
            const reasonId = `${uid}-reason-${i}`;
            const reason = pack.error ? t(`shaders.reasons.${pack.error}`, { defaultValue: pack.error }) : '';
            return (
              <button
                key={pack.id}
                ref={(el) => {
                  items.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                aria-disabled={disabled || undefined}
                aria-label={pack.name}
                aria-describedby={pack.error ? reasonId : undefined}
                tabIndex={i === focusIndex ? 0 : -1}
                data-testid="shader-pack"
                data-pack-id={pack.id}
                onKeyDown={(e) => onKeyDown(e, i)}
                onClick={() => !disabled && !selected && choose(pack)}
                className={cn(
                  'flex items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none transition-colors duration-(--dur-1) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ring)',
                  selected ? 'bg-control-hi' : disabled ? 'cursor-default' : 'hover:bg-control',
                )}
              >
                {pack.error ? (
                  <Warning size={ICON.md} className="mt-px shrink-0 text-warning" aria-hidden="true" />
                ) : (
                  <SunHorizon size={ICON.md} weight={selected ? ICON_WEIGHT.active : ICON_WEIGHT.normal} className={cn('mt-px shrink-0', selected ? 'text-primary-text' : 'text-fg-faint')} aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate text-sm', disabled && 'text-fg-muted')} title={pack.name}>
                    {pack.name}
                  </span>
                  {pack.error && (
                    <span id={reasonId} className="block text-xs leading-relaxed text-warning">
                      {reason}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {!!packs?.length && <p className="text-xs text-fg-muted">{t('shaders.packs.hint')}</p>}
      <p className="text-xs text-fg-muted" data-testid="shader-trust">
        {t('shaders.packs.trust')}
      </p>
    </section>
  );
}

// ---- 游戏时间 ----

function DayStrip({ tick, onChange, onCommit, sweep, label }: { tick: number; onChange(tick: number): void; onCommit(): void; sweep: { from: number; to: number }[]; label: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const fromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    // 默认吸附到 100 tick（游戏里 6 分钟），按住 Shift 精确到 1 tick
    const step = e.shiftKey ? 1 : 100;
    // 最右端等于 End，不能让滑块在拖到尽头时跳回起点。
    onChange(Math.min(DAY_TICKS - 1, Math.round((ratio * DAY_TICKS) / step) * step));
  };
  const end = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onCommit();
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 1000 : 100;
    let next: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = tick + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = tick - step;
    else if (e.key === 'PageUp') next = tick + 1000;
    else if (e.key === 'PageDown') next = tick - 1000;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = DAY_TICKS - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    onChange(wrapTick(next));
  };
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={DAY_TICKS - 1}
      aria-valuenow={tick}
      aria-valuetext={t('shaders.time.readout', { clock: tickClock(tick), tick })}
      data-testid="shader-day-strip"
      className="shader-sky relative h-7 cursor-pointer touch-none rounded-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ring)"
      onKeyDown={onKey}
      // 按住方向键连续改时也节流，松键写入最后的值
      onKeyUp={onCommit}
      onBlur={onCommit}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = true;
        fromPointer(e);
      }}
      onPointerMove={(e) => dragging.current && fromPointer(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      {/* 四个熟悉的时刻画成细刻度 */}
      {TIME_PRESETS.map((p) => (
        <span key={p.key} aria-hidden="true" className="shader-sky-tick absolute bottom-0 h-1.5 w-px" style={{ left: `${(p.tick / DAY_TICKS) * 100}%` }} />
      ))}
      {sweep.map((s, i) => (
        <span
          key={i}
          aria-hidden="true"
          title={t('shaders.time.sweep')}
          data-testid="shader-day-sweep"
          className="shader-sky-sweep absolute inset-y-1 rounded-sm"
          style={{ left: `${s.from * 100}%`, width: `${(s.to - s.from) * 100}%` }}
        />
      ))}
      <span aria-hidden="true" className="shader-sky-needle pointer-events-none absolute inset-y-0 -ml-px w-0.5" style={{ left: `${(tick / DAY_TICKS) * 100}%` }}>
        <span className="shader-sky-thumb absolute top-1/2 left-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full" />
      </span>
    </div>
  );
}

/** 光影自己的天空。缺省关：打开后画面不透明，导出不再有透明通道 */
function SkySection({ shader }: { shader: ShaderSettings }) {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-2 border-t border-divider pt-2" aria-labelledby="shader-sky-title">
      <div className="flex items-center gap-2">
        <h3 id="shader-sky-title" className="flex-1 font-medium">
          {t('shaders.sky.title')}
        </h3>
        <Switch checked={shader.sky === true} aria-labelledby="shader-sky-title" aria-describedby="shader-sky-note" data-testid="shader-sky" onCheckedChange={(on) => patchShader({ sky: on || undefined })} />
      </div>
      <p id="shader-sky-note" className="text-xs leading-relaxed text-fg-subtle">
        {t(shader.sky ? 'shaders.sky.onHint' : 'shaders.sky.offHint')}
      </p>
    </section>
  );
}

function WorldTimeSection({ shader }: { shader: ShaderSettings }) {
  const { t } = useTranslation();
  const duration = useTransportStore((s) => s.duration);
  const stored: WorldTime = shader.worldTime ?? DEFAULT_WORLD_TIME;
  const [wt, setWt, flush] = useThrottledWrite<WorldTime>(stored, (worldTime) => patchShader({ worldTime }));
  const advancing = wt.speed !== 0;
  const set = (patch: Partial<WorldTime>) => setWt({ ...wt, ...patch });
  // 点一下就定的操作（模式、预设）不等节流
  const commit = (patch: Partial<WorldTime>) => {
    set(patch);
    flush();
  };
  const sweep = useMemo(() => (advancing ? sweepSegments(wt.start, wt.speed, duration) : []), [advancing, wt.start, wt.speed, duration]);
  return (
    <section className="flex flex-col gap-2 border-t border-divider pt-2" aria-labelledby="shader-time-title" onPointerUp={flush} onPointerCancel={flush} onBlur={flush}>
      <div className="flex items-center gap-2">
        <h3 id="shader-time-title" className="flex-1 font-medium">
          {t('shaders.time.title')}
        </h3>
        <ToggleGroup
          value={[advancing ? 'advance' : 'fixed']}
          onValueChange={(v) => {
            const mode = v[0];
            if (mode === 'fixed') commit({ speed: 0 });
            else if (mode === 'advance' && !advancing) commit({ speed: GAME_SPEED });
          }}
          aria-label={t('shaders.time.mode')}
          data-testid="shader-time-mode"
        >
          <ToggleGroupItem value="fixed">{t('shaders.time.fixed')}</ToggleGroupItem>
          <ToggleGroupItem value="advance">{t('shaders.time.advance')}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <DayStrip tick={wt.start} onChange={(start) => set({ start })} onCommit={flush} sweep={sweep} label={advancing ? t('shaders.time.start') : t('shaders.time.title')} />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="num whitespace-nowrap text-sm" data-testid="shader-time-readout">
          {t('shaders.time.readout', { clock: tickClock(wt.start), tick: wt.start })}
        </span>
        <div className="flex flex-1 justify-end gap-0.5" role="group" aria-label={t('shaders.time.presetsLabel')}>
          {TIME_PRESETS.map((p) => (
            <Button key={p.key} variant="ghost" size="sm" aria-pressed={wt.start === p.tick} className={cn(wt.start === p.tick && 'bg-control-hi')} onClick={() => commit({ start: p.tick })}>
              {t(`shaders.time.presets.${p.key}`)}
            </Button>
          ))}
        </div>
      </div>
      {advancing && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-fg-muted" aria-hidden="true">
              {t('shaders.time.speed')}
            </span>
            <ScrubNumberField value={wt.speed} onChange={(speed) => set({ speed })} min={-24000} max={24000} step={1} unit={t('shaders.time.speedUnit')} label={t('shaders.time.speed')} className="flex-1" testId="shader-time-speed" />
          </div>
          <p className="text-xs leading-relaxed text-fg-subtle">{t('shaders.time.speedHint')}</p>
        </div>
      )}
    </section>
  );
}

// ---- 生效时段 ----

function IntervalSection({ shader }: { shader: ShaderSettings }) {
  const { t } = useTranslation();
  const duration = useTransportStore((s) => s.duration);
  const end = duration > 0 ? Math.min(30, duration) : 30;
  const [interval, setInterval, flush] = useThrottledWrite<Interval | undefined>(shader.interval, (next) => patchShader({ interval: next }));
  const commit = (next: Interval | undefined) => {
    setInterval(next);
    flush();
  };
  return (
    <section className="flex flex-col gap-2 border-t border-divider pt-2" aria-labelledby="shader-interval-title" onPointerUp={flush} onPointerCancel={flush} onBlur={flush}>
      <div className="flex items-center gap-2">
        <h3 id="shader-interval-title" className="flex-1 font-medium">
          {t('shaders.interval.title')}
        </h3>
        <ToggleGroup
          value={[interval ? 'range' : 'all']}
          onValueChange={(v) => {
            if (v[0] === 'all') commit(undefined);
            else if (v[0] === 'range' && !interval) commit({ from: 0, to: end });
          }}
          aria-label={t('shaders.interval.title')}
          data-testid="shader-interval-mode"
        >
          <ToggleGroupItem value="all">{t('shaders.interval.all')}</ToggleGroupItem>
          <ToggleGroupItem value="range">{t('shaders.interval.range')}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {interval && (
        <>
          <div className="flex gap-1.5">
            <ScrubNumberField
              value={interval.from}
              onChange={(from) => setInterval({ from, to: Math.max(from, interval.to) })}
              min={0}
              max={end}
              step={0.01}
              minDecimals={2}
              unit={t('shaders.interval.unit')}
              lead={t('shaders.interval.from')}
              label={t('shaders.interval.from')}
              className="flex-1"
              testId="shader-interval-from"
            />
            <ScrubNumberField
              value={interval.to}
              onChange={(to) => setInterval({ from: Math.min(interval.from, to), to })}
              min={0}
              max={end}
              step={0.01}
              minDecimals={2}
              unit={t('shaders.interval.unit')}
              lead={t('shaders.interval.to')}
              label={t('shaders.interval.to')}
              className="flex-1"
              testId="shader-interval-to"
            />
          </div>
          <p className="text-xs leading-relaxed text-fg-subtle">{t('shaders.interval.hint')}</p>
        </>
      )}
    </section>
  );
}

// ---- 方块光源 ----

function LightSection({ shader }: { shader: ShaderSettings }) {
  const { t } = useTranslation();
  const [light, setLight, flush] = useThrottledWrite<Light | undefined>(shader.light, (next) => patchShader({ light: next }));
  const commit = (next: Light | undefined) => {
    setLight(next);
    flush();
  };
  const axis = (i: 0 | 1 | 2, v: number) => {
    if (!light) return;
    const position: [number, number, number] = [...light.position];
    position[i] = v;
    setLight({ ...light, position });
  };
  return (
    <section className="flex flex-col gap-2 border-t border-divider pt-2" aria-labelledby="shader-light-title" onPointerUp={flush} onPointerCancel={flush} onBlur={flush}>
      <div className="flex items-center gap-2">
        <h3 id="shader-light-title" className="flex-1 font-medium">
          {t('shaders.light.title')}
        </h3>
        <Switch
          checked={!!light}
          aria-label={t('shaders.light.toggle')}
          aria-describedby="shader-light-note"
          data-testid="shader-light"
          onCheckedChange={(on) => commit(on ? { position: [...DEFAULT_LIGHT.position], level: DEFAULT_LIGHT.level } : undefined)}
        />
      </div>
      {/* 方块光源不需要光影包：没有光影时照亮模板里受光照的材质 */}
      <p id="shader-light-note" className="text-xs leading-relaxed text-fg-subtle">
        {light ? t('shaders.light.hint') : t('shaders.light.noPack')}
      </p>
      {light && (
        <>
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-fg-muted" aria-hidden="true">
              {t('shaders.light.position')}
            </span>
            <div className="flex flex-1 gap-1" role="group" aria-label={t('shaders.light.position')}>
              {(['x', 'y', 'z'] as const).map((k, i) => (
                <ScrubNumberField
                  key={k}
                  value={light.position[i]!}
                  onChange={(v) => axis(i as 0 | 1 | 2, v)}
                  min={-MAX_LIGHT_AXIS}
                  max={MAX_LIGHT_AXIS}
                  step={0.1}
                  lead={k.toUpperCase()}
                  label={t(`shaders.light.${k}`)}
                  className="min-w-0 flex-1"
                  testId={`shader-light-${k}`}
                />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-fg-muted" aria-hidden="true">
              {t('shaders.light.level')}
            </span>
            <ScrubNumberField value={light.level} onChange={(level) => setLight({ ...light, level: Math.round(level) })} min={0} max={15} step={1} fill label={t('shaders.light.level')} className="flex-1" testId="shader-light-level" />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-fg-muted" aria-hidden="true">
              {t('shaders.light.color')}
            </span>
            <div className="flex flex-1 items-center gap-2">
              <Switch
                checked={!!light.color}
                aria-label={t('shaders.light.customColor')}
                data-testid="shader-light-custom-color"
                onCheckedChange={(on) => commit(on ? { ...light, color: '#FFD9A0' } : { position: light.position, level: light.level })}
              />
              {light.color ? (
                <div className="min-w-0 flex-1">
                  <ColorField value={light.color} onChange={(color) => setLight({ ...light, color: color.slice(0, 7) })} label={t('shaders.light.color')} testId="shader-light-color" />
                </div>
              ) : (
                <span className="text-xs text-fg-subtle">{t('shaders.light.defaultColor')}</span>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

// ---- 光影选项 ----

function OptionsSection({ shader, packId }: { shader: ShaderSettings; packId: string }) {
  const { t } = useTranslation();
  const info = useShaderStore((s) => s.options[packId]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // 没缓存时读；重新扫描会让缓存失效（光影包内容变了而 id 没变），这时 info 回到 undefined，再读一次
  useEffect(() => {
    if (info === undefined) void useShaderStore.getState().loadOptions(packId);
  }, [packId, info]);
  const ready: ShaderOptionsInfo | null = info && info !== 'loading' ? info : null;
  const defs = useMemo(() => ready?.options ?? [], [ready]);
  const changed = ready ? changedCount(defs, shader.options) : 0;
  const write = (options: Record<string, string>) => patchShader({ options });

  return (
    <section className="flex flex-col gap-2 border-t border-divider pt-2" aria-labelledby="shader-options-title">
      <h3 id="shader-options-title" className="font-medium">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? 'shader-options-body' : undefined}
          data-testid="shader-options-toggle"
          onClick={() => setOpen((o) => !o)}
          className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-sm px-1 py-0.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-(--ring)"
        >
          <CaretRight size={ICON.xs} weight="fill" className={cn('shrink-0 text-fg-subtle transition-transform duration-(--dur-2)', open && 'rotate-90')} aria-hidden="true" />
          <span className="flex-1">{t('shaders.options.title')}</span>
          {changed > 0 && <Badge>{t('shaders.options.changed', { count: changed })}</Badge>}
        </button>
      </h3>
      {open && (
        <div id="shader-options-body" className="flex flex-col gap-2" data-testid="shader-options">
          {!info || info === 'loading' ? (
            <p role="status" className="flex items-center gap-2 text-xs text-fg-muted">
              <Spinner className="size-3.5" />
              {t('shaders.options.loading')}
            </p>
          ) : info.error ? (
            <ShaderIssue issue={info.error} />
          ) : defs.length === 0 ? (
            <p className="text-xs text-fg-muted">{t('shaders.options.none')}</p>
          ) : (
            <OptionList info={info} defs={defs} options={shader.options} query={query} setQuery={setQuery} write={write} />
          )}
        </div>
      )}
    </section>
  );
}

// 预设名来自 profile.<名字>，不含空格，所以“自定”用带空格的值不会撞名
const CUSTOM = ' custom';

function OptionList({ info, defs, options, query, setQuery, write }: { info: ShaderOptionsInfo; defs: readonly ShaderOptionDef[]; options: Record<string, string>; query: string; setQuery(q: string): void; write(o: Record<string, string>): void }) {
  const { t, i18n } = useTranslation();
  const labels = useMemo(() => shaderLabels(info.lang, i18n.language), [info.lang, i18n.language]);
  const values = effectiveOptions(defs, options);
  const profileNames = Object.keys(info.profiles);
  const profile = profileNames.length > 0 ? matchProfile(defs, info.profiles, options) : null;
  const profileComment = labels.profileComment();
  const sliders = useMemo(() => new Set(info.sliders), [info.sliders]);
  const tree = useMemo(() => screenTree(defs, info.screens), [defs, info.screens]);
  const paths = useMemo(() => screenPaths(tree), [tree]);
  const [openScreens, setOpenScreens] = useState<ReadonlySet<string>>(() => new Set());
  const searching = query.trim().length > 0;
  const shown = searching ? searchOptions(defs, query, labels) : null;
  const screenLabel = (name: string) => (name === OTHER_SCREEN ? t('shaders.options.other') : labels.screen(name));

  const row = (def: ShaderOptionDef, path?: string) => (
    <OptionRow key={def.name} def={def} labels={labels} path={path} value={values[def.name] ?? def.defaultValue} slider={sliders.has(def.name)} onChange={(v) => write(setOption(defs, options, def.name, v))} />
  );
  const toggleScreen = (path: string) =>
    setOpenScreens((s) => {
      const next = new Set(s);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  return (
    <>
      {profileNames.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-fg-muted" aria-hidden="true">
              {t('shaders.options.profile')}
            </span>
            <Select
              value={profile ?? CUSTOM}
              onValueChange={(name) => {
                const p = typeof name === 'string' && Object.hasOwn(info.profiles, name) ? info.profiles[name] : undefined;
                if (p) write(applyProfile(defs, p));
              }}
            >
              <SelectTrigger className="flex-1" aria-label={t('shaders.options.profile')} aria-describedby={profileComment ? 'shader-profile-comment' : undefined} data-testid="shader-profile">
                <SelectValue>{(v: unknown) => (v === CUSTOM ? t('shaders.options.custom') : labels.profile(String(v)))}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {profile === null && (
                  <SelectItem value={CUSTOM} disabled>
                    {t('shaders.options.custom')}
                  </SelectItem>
                )}
                {profileNames.map((name) => (
                  <SelectItem key={name} value={name}>
                    {labels.profile(name)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {profileComment && (
            <p id="shader-profile-comment" className="pl-18 text-xs leading-relaxed text-fg-subtle">
              {profileComment}
            </p>
          )}
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            // Esc 先清空搜索，不关掉整个弹层
            if (e.key === 'Escape' && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery('');
            }
          }}
          placeholder={t('shaders.options.search')}
          aria-label={t('shaders.options.search')}
          aria-controls="shader-options-list"
          data-testid="shader-options-search"
          className="flex-1"
        />
        <Button variant="ghost" size="sm" disabled={changedCount(defs, options) === 0} onClick={() => write({})} data-testid="shader-options-reset">
          {t('shaders.options.reset')}
        </Button>
      </div>
      <p role="status" className="sr-only">
        {shown ? t('shaders.options.matches', { count: shown.length }) : ''}
      </p>
      {/* 列表不再套内部滚动：弹层本身会滚，分组默认收起 */}
      <div id="shader-options-list">
        {shown ? (
          shown.length === 0 ? (
            <p className="text-xs text-fg-muted">{t('shaders.options.noMatch')}</p>
          ) : (
            <ul className="flex flex-col">{shown.map((def) => row(def, (paths.get(def.name) ?? []).map(screenLabel).join(' › ') || undefined))}</ul>
          )
        ) : tree ? (
          <ScreenList nodes={tree} depth={0} openScreens={openScreens} toggle={toggleScreen} screenLabel={screenLabel} labels={labels} options={options} row={row} />
        ) : (
          <ul className="flex flex-col">{defs.map((def) => row(def))}</ul>
        )}
      </div>
    </>
  );
}

function ScreenList({
  nodes,
  depth,
  openScreens,
  toggle,
  screenLabel,
  labels,
  options,
  row,
}: {
  nodes: readonly ScreenNode<ShaderOptionDef>[];
  depth: number;
  openScreens: ReadonlySet<string>;
  toggle(path: string): void;
  screenLabel(name: string): string;
  labels: ShaderLabels;
  options: Record<string, string>;
  row(def: ShaderOptionDef): React.ReactNode;
}) {
  const { t } = useTranslation();
  const uid = useId();
  return (
    <ul className="flex flex-col">
      {nodes.map((node, i) => {
        if (node.kind === 'option') return row(node.def);
        const open = openScreens.has(node.path);
        const bodyId = `${uid}-screen-${i}`;
        const buttonId = `${bodyId}-button`;
        const inner = screenOptions(node.items);
        const changed = changedCount(inner, options);
        const comment = node.name === OTHER_SCREEN ? undefined : labels.screenComment(node.name);
        return (
          <li key={node.path} data-testid="shader-option-group" data-screen={node.name === OTHER_SCREEN ? '' : node.name} className="flex flex-col">
            <button
              id={buttonId}
              type="button"
              aria-expanded={open}
              aria-controls={open ? bodyId : undefined}
              aria-description={comment}
              title={comment ?? screenLabel(node.name)}
              data-testid="shader-option-group-toggle"
              onClick={() => toggle(node.path)}
              className="-mx-1 flex min-h-(--h-row) items-center gap-1.5 rounded-sm px-1 text-left outline-none hover:bg-control focus-visible:outline-2 focus-visible:outline-(--ring)"
            >
              <CaretRight size={ICON.xs} weight="fill" className={cn('shrink-0 text-fg-subtle transition-transform duration-(--dur-2)', open && 'rotate-90')} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{screenLabel(node.name)}</span>
              {changed > 0 && (
                <span className="num shrink-0 text-xs text-mark" aria-label={t('shaders.options.changed', { count: changed })}>
                  {changed}
                </span>
              )}
              <span className="num shrink-0 text-xs text-fg-muted" aria-hidden="true">
                {inner.length}
              </span>
            </button>
            {open && (
              <div id={bodyId} role="group" aria-labelledby={buttonId} className={cn('ml-1.5 border-l border-divider pl-2', depth >= 3 && 'ml-0.5 pl-1.5')}>
                <ScreenList nodes={node.items} depth={depth + 1} openScreens={openScreens} toggle={toggle} screenLabel={screenLabel} labels={labels} options={options} row={row} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function OptionRow({ def, labels, path, value, slider, onChange }: { def: ShaderOptionDef; labels: ShaderLabels; path?: string | undefined; value: string; slider: boolean; onChange(value: string): void }) {
  const { t } = useTranslation();
  const uid = useId();
  const changed = value !== def.defaultValue;
  const label = labels.option(def.name);
  const comment = labels.optionComment(def);
  const commentId = comment ? `${uid}-comment` : undefined;
  const index = Math.max(0, def.values.indexOf(value));
  // 滑块拖动时只更新显示，松手（或键盘改值）才写工程：改光影选项要重新编译光影
  const [draft, setDraft] = useState<number | null>(null);
  const adjusting = useRef(false);
  const shownIndex = draft ?? index;
  const shownValue = def.values[shownIndex] ?? value;
  const commitSlider = () => {
    adjusting.current = false;
    if (draft === null) return;
    setDraft(null);
    if (shownValue !== value) onChange(shownValue);
  };
  let control;
  if (isToggle(def)) {
    control = <Switch checked={value === 'true'} aria-label={label} aria-describedby={commentId} onCheckedChange={(on) => onChange(on ? 'true' : 'false')} />;
  } else if (slider && def.values.length > 1) {
    const valueLabel = labels.value(def, shownValue);
    control = (
      <div className="flex w-40 items-center gap-2" data-testid="shader-option-slider">
        {/* 原生滑块把本地化值直接交给读屏；拖动和按键重复期间不触发重编译。 */}
        <input
          type="range"
          className="h-6 min-w-0 flex-1 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-(--ring)"
          aria-label={label}
          aria-describedby={commentId}
          aria-valuetext={valueLabel}
          min={0}
          max={def.values.length - 1}
          step={1}
          value={shownIndex}
          onPointerDown={() => { adjusting.current = true; }}
          onKeyDown={() => { adjusting.current = true; }}
          onChange={(e) => {
            const next = e.currentTarget.valueAsNumber;
            if (adjusting.current) setDraft(next);
            else onChange(def.values[next] ?? value);
          }}
          onPointerUp={commitSlider}
          onPointerCancel={commitSlider}
          onKeyUp={commitSlider}
          onBlur={commitSlider}
        />
        <span className="num w-12 shrink-0 truncate text-right text-xs text-fg-muted" title={valueLabel} aria-hidden="true" data-testid="shader-option-value">
          {valueLabel}
        </span>
      </div>
    );
  } else {
    control = (
      <Select value={value} onValueChange={(v) => typeof v === 'string' && onChange(v)}>
        <SelectTrigger className="w-40" aria-label={label} aria-describedby={commentId}>
          <SelectValue>{(v: unknown) => labels.value(def, String(v))}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {def.values.map((v) => (
            <SelectItem key={v} value={v}>
              {labels.value(def, v)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <li className="group flex min-h-(--h-row) items-center gap-2 py-0.5" data-testid="shader-option" data-option={def.name}>
      <span className="relative flex min-w-0 flex-1 items-center gap-1.5">
        {/* 改过的选项：琥珀小点，点一下恢复默认（同属性面板，6.5） */}
        <button
          type="button"
          aria-label={t('shaders.options.resetOne', { name: label })}
          disabled={!changed}
          onClick={() => onChange(def.defaultValue)}
          className={cn('flex size-3 shrink-0 items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-(--ring)', !changed && 'pointer-events-none')}
        >
          <span className={cn('size-1.5 rounded-full', changed ? 'bg-mark' : 'bg-transparent')} />
        </button>
        <span className="min-w-0" title={[label === def.name ? '' : def.name, comment ?? ''].filter(Boolean).join('\n') || def.name}>
          <span className="block truncate text-sm">{label}</span>
          {path && <span className="block truncate text-xs text-fg-muted">{path}</span>}
          {comment && (
            <span id={commentId} className="block truncate text-xs text-fg-subtle">
              {comment}
            </span>
          )}
        </span>
      </span>
      {control}
    </li>
  );
}
