import { useEffect, useRef, useState } from 'react';
import { Badge, Input, Spinner } from '@allay/ui/components/misc';
import { Button } from '@allay/ui/components/button';
import { ArrowClockwise, MagnifyingGlass } from '@phosphor-icons/react';
import type { WallRow } from '../../../../activation/src/community-schema';
import { usePrefs } from '../prefs';
import { community } from './community';
import { frameLabel, portalCopy } from './portalCopy';
import './wall.css';

export const wallCopy = {
  'zh-CN': {
    show: '查看实时鸣谢', center: '前往个人中心', available: '待认领', claimed: '已认领',
    intro: '每一帧，记录一位赞助者。点选前 60 帧，查看谁和我们一起走过了第一秒。',
    all: '完整鸣谢名单', find: '搜索帧号或昵称', empty: '还没有人认领纪念帧。', missing: '没有找到匹配的帧号或昵称。',
    choose: '选择空闲帧号', anonymous: '匿名赞助者',
  },
  en: {
    show: 'View live credits', center: 'My profile', available: 'Available', claimed: 'Claimed',
    intro: 'One frame for each supporter. Select a frame to meet the people behind our first second.',
    all: 'All credits', find: 'Find a frame or name', empty: 'No frames have been claimed yet.', missing: 'No matching frames or names.',
    choose: 'Choose an available frame', anonymous: 'Anonymous supporter',
  },
};

function useWall() {
  const [version, setVersion] = useState(0);
  const [rows, setRows] = useState<WallRow[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void community({ action: 'wall' }, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if ('rows' in result) setRows(result.rows.sort((a, b) => a.frame - b.frame));
      else setError(true);
    });
    return () => controller.abort();
  }, [version]);

  return { rows, error, refresh() { setError(false); setRows(null); setVersion((n) => n + 1); } };
}

const frames = Array.from({ length: 60 }, (_, i) => i + 1);

function FirstSecond({ rows, pick, selected }: { rows: WallRow[]; pick?: (frame: number) => void; selected?: number }) {
  const { language } = usePrefs();
  const t = portalCopy[language];
  const labels = wallCopy[language];
  const taken = new Map(rows.filter((row) => row.frame <= 60).map((row) => [row.frame, row]));
  const [active, setActive] = useState(selected && selected <= 60 ? selected : taken.keys().next().value ?? 1);
  const [hover, setHover] = useState<number | null>(null);
  const current = hover ?? active;
  const strip = useRef<HTMLDivElement>(null);
  const name = (frame: number) => taken.has(frame) ? taken.get(frame)?.name ?? labels.anonymous : labels.available;

  return (
    <div className="fw-first">
      <div className="fw-heading">
        <h3>{t.first}</h3>
        <span className="t-tab">{labels.claimed} {taken.size} / 60</span>
      </div>
      <div
        ref={strip}
        className="fw-strip"
        role="group"
        aria-label={pick ? labels.choose : t.first}
        data-testid="frame-wall"
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (!strip.current) return;
          const columns = getComputedStyle(strip.current).gridTemplateColumns.split(' ').length;
          const next = {
            ArrowLeft: active - 1, ArrowRight: active + 1, ArrowUp: active - columns, ArrowDown: active + columns, Home: 1, End: 60,
          }[e.key];
          if (next === undefined) return;
          e.preventDefault();
          strip.current.querySelector<HTMLButtonElement>('[data-frame="' + Math.min(60, Math.max(1, next)) + '"]')?.focus();
        }}
      >
        {frames.map((frame) => (
          <button
            key={frame}
            data-frame={frame}
            type="button"
            data-taken={taken.has(frame)}
            aria-label={frameLabel(t, frame) + ' · ' + name(frame)}
            aria-pressed={frame === (pick ? selected : active)}
            aria-disabled={!!pick && taken.has(frame)}
            tabIndex={frame === active ? 0 : -1}
            onPointerEnter={() => setHover(frame)}
            onFocus={() => { setActive(frame); setHover(null); }}
            onClick={() => {
              setActive(frame);
              if (!taken.has(frame)) pick?.(frame);
            }}
          >
            {String(frame).padStart(2, '0')}
          </button>
        ))}
      </div>
      <div className="fw-readout" role="status">
        <span className="t-tab">{frameLabel(t, current)}</span>
        <bdi>{name(current)}</bdi>
        {taken.get(current)?.creator && <Badge variant="amethyst">{t.creatorRole}</Badge>}
      </div>
    </div>
  );
}

export function Wall({ pick, selected }: { pick?: (frame: number) => void; selected?: number }) {
  const { language } = usePrefs();
  const t = portalCopy[language];
  const labels = wallCopy[language];
  const { rows, error, refresh } = useWall();
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const matches = rows?.filter((row) =>
    !query || row.frame === Number(query) || (row.name ?? labels.anonymous).toLowerCase().includes(query),
  );

  return (
    <div className="fw-wrap">
      <div className="fw-heading">
        {error ? <p role="alert">{t.unavailable}</p> :
          !rows ? <span role="status"><Spinner /> {t.loading}</span> :
          <p>{pick ? labels.choose : labels.intro}</p>}
        {(rows || error) && (
          <Button type="button" variant="ghost" onClick={refresh} size="icon" aria-label={t.refresh} title={t.refresh}>
            <ArrowClockwise size={18} />
          </Button>
        )}
      </div>
      {rows && (
        <div className="fw-body">
          <FirstSecond rows={rows} pick={pick} selected={selected} />
          {!pick && matches && (
            <section className="fw-list">
              <div className="fw-heading">
                <h3>{labels.all}</h3>
                <span className="t-tab">{matches.length} / {rows.length}</span>
              </div>
              <div className="fw-search">
                <MagnifyingGlass size={18} aria-hidden="true" />
                <Input
                  id="credit-search" type="search" maxLength={40} value={filter}
                  onChange={(e) => setFilter(e.currentTarget.value)}
                  placeholder={labels.find} aria-label={labels.find}
                />
              </div>
              {matches.length === 0 && <p role="status">{rows.length ? labels.missing : labels.empty}</p>}
              <ol data-testid="credits-list">
                {matches.map((row) => (
                  <li key={row.frame}>
                    <span className="t-tab">{frameLabel(t, row.frame)}</span>
                    <bdi>{row.name ?? labels.anonymous}</bdi>
                    {row.creator && <Badge variant="amethyst">{t.creatorRole}</Badge>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
