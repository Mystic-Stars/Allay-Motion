// 存档的俯视图：每列最高的方块按贴图的平均色画，北边的方块更高就暗一点。只取看得到的那部分，一块一块从中间往外读。
// 框选：左键拖出范围；移动：左键拖、或任何时候按住中键、右键拖；滚轮缩放。
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { BIOME_CLIMATES, BIOME_PRESETS, type WorldBox } from '@allay/assets';
import { TILE_BLOCKS, type BadChunk, type WorldDimension, type WorldTile } from '../../../shared/worlds';
import { currentStamp } from '../../stores/resourceStore';
import { BlockColors, fallbackColor } from './block-info';
import { DETAIL_SCALE, toBlock, visibleTiles, zoomAt, type MapView } from './view';

interface Drawn {
  image: OffscreenCanvas;
  tile: WorldTile;
}
/** 留着的块数：每块 64 KB 像素加 64 KB 数据 */
const KEEP = 800;

let colors = { stamp: '', of: new BlockColors() };
function blockColors(): BlockColors {
  const stamp = currentStamp();
  if (colors.stamp !== stamp) colors = { stamp, of: new BlockColors() };
  return colors.of;
}

async function paint(tile: WorldTile): Promise<Drawn> {
  const colors = blockColors();
  const palette = await colors.get(tile.names);
  const rgb = tile.names.map((n) => palette.get(n) ?? fallbackColor(n));
  const tints = tile.climates && tile.names.map((n) => colors.tint(n));
  const image = new OffscreenCanvas(TILE_BLOCKS, TILE_BLOCKS);
  const g = image.getContext('2d')!;
  const data = g.createImageData(TILE_BLOCKS, TILE_BLOCKS);
  for (let i = 0; i < tile.cells.length; i++) {
    const c = tile.cells[i]!;
    if (c === 0) continue;
    const north = i >= TILE_BLOCKS && tile.cells[i - TILE_BLOCKS] ? tile.heights[i - TILE_BLOCKS]! : tile.heights[i]!;
    const shade = tile.heights[i]! < north ? 0.8 : tile.heights[i]! > north ? 1.15 : 1;
    const tint = tints?.[c - 1];
    const climate = tint && tile.climates ? BIOME_PRESETS[tile.climates[i]! - 1] : undefined;
    for (let k = 0; k < 3; k++) {
      const ratio = climate && tint ? BIOME_CLIMATES[climate].colors[tint][k]! / BIOME_CLIMATES.plains.colors[tint][k]! : 1;
      data.data[i * 4 + k] = Math.min(255, rgb[c - 1]![k]! * shade * ratio);
    }
    data.data[i * 4 + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  return { image, tile };
}

export interface WorldMapProps {
  dimension: WorldDimension;
  /** 俯视图只看这个高度范围 */
  minY: number;
  maxY: number;
  box: WorldBox | null;
  view: MapView;
  panning: boolean;
  onView(view: MapView): void;
  onPick(x1: number, z1: number, x2: number, z2: number): void;
  load(x: number, z: number): Promise<WorldTile | null>;
}

/** 换存档、维度或高度范围时由调用方换 key 重建，旧的块不会混进来 */
export function WorldMap({ dimension, box, view, panning, onView, onPick, load }: WorldMapProps) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const tiles = useRef(new Map<string, Drawn | 'failed'>());
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState<{ x: number; z: number; y: number | null; name: string | null } | null>(null);
  const drag = useRef<{ pan: boolean; px: number; py: number; view: MapView; from: [number, number] } | null>(null);
  const regions = useMemo(() => new Set(dimension.regions.map(([x, z]) => `${x},${z}`)), [dimension]);
  const wanted = useRef<[number, number][]>([]);
  const running = useRef(false);
  const alive = useRef(true);
  const args = useRef({ load });
  args.current = { load };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const el = canvas.current!;
    const watch = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // 一次取一块；每取完一块按现在的画面重新挑，挪走以后不再去读看不见的
  useEffect(() => {
    wanted.current = size[0] > 0 ? visibleTiles(view, size[0], size[1], regions) : [];
    if (running.current) return;
    running.current = true;
    void (async () => {
      for (;;) {
        const next = wanted.current.find(([x, z]) => !tiles.current.has(`${x},${z}`));
        if (!next || !alive.current) break;
        setLoading(true);
        const tile = await args.current.load(next[0], next[1]).catch(() => null);
        const drawn = tile ? await paint(tile).catch(() => null) : null;
        if (!alive.current) break;
        tiles.current.set(`${next[0]},${next[1]}`, drawn ?? 'failed');
        const seen = new Set(wanted.current.map(([x, z]) => `${x},${z}`));
        for (const key of tiles.current.keys()) {
          if (tiles.current.size <= KEEP) break;
          if (!seen.has(key)) tiles.current.delete(key);
        }
        setVersion((v) => v + 1);
      }
      running.current = false;
      if (alive.current) setLoading(false);
    })();
  }, [view, size, regions]);

  useEffect(() => {
    const el = canvas.current!;
    const [w, h] = size;
    if (w === 0) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.round(w * ratio);
    el.height = Math.round(h * ratio);
    const g = el.getContext('2d')!;
    const css = getComputedStyle(el);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const sx = (x: number) => (x - view.x) * view.scale + w / 2;
    const sy = (z: number) => (z - view.z) * view.scale + h / 2;
    // 有地形但还没读到的地方
    g.fillStyle = css.getPropertyValue('--control');
    const r = 512 * view.scale;
    for (const [x, z] of dimension.regions) {
      const px = sx(x * 512);
      const py = sy(z * 512);
      if (px < w && py < h && px + r > 0 && py + r > 0) g.fillRect(px, py, Math.max(1, r - 1), Math.max(1, r - 1));
    }
    g.imageSmoothingEnabled = view.scale < 1;
    const side = TILE_BLOCKS * view.scale;
    const bad: BadChunk[] = [];
    if (view.scale >= DETAIL_SCALE)
      for (const [key, d] of tiles.current) {
        const [x, z] = key.split(',').map(Number) as [number, number];
        const px = sx(x * TILE_BLOCKS);
        const py = sy(z * TILE_BLOCKS);
        if (px >= w || py >= h || px + side <= 0 || py + side <= 0 || d === 'failed') continue;
        g.drawImage(d.image, px, py, side, side);
        bad.push(...d.tile.bad);
      }
    g.fillStyle = css.getPropertyValue('--destructive');
    g.globalAlpha = 0.5;
    for (const c of bad) g.fillRect(sx(c.x * 16), sy(c.z * 16), 16 * view.scale, 16 * view.scale);
    g.globalAlpha = 1;
    if (box) {
      const at = [sx(box.min[0]), sy(box.min[2]), (box.max[0] - box.min[0] + 1) * view.scale, (box.max[2] - box.min[2] + 1) * view.scale] as const;
      g.fillStyle = css.getPropertyValue('--primary');
      g.globalAlpha = 0.1;
      g.fillRect(...at);
      g.globalAlpha = 1;
      // 深色衬一圈，压在什么颜色上都看得见
      g.lineWidth = 4;
      g.strokeStyle = 'rgb(0 0 0 / 0.6)';
      g.strokeRect(...at);
      g.lineWidth = 2;
      g.strokeStyle = css.getPropertyValue('--primary');
      g.strokeRect(...at);
    }
  }, [view, size, version, box, dimension]);

  // React 的 onWheel 是被动监听，拦不住外层滚动
  const latest = useRef({ view, size, onView });
  latest.current = { view, size, onView };
  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = latest.current;
      at.onView(zoomAt(at.view, at.size[0], at.size[1], e.offsetX, e.offsetY, 2 ** (-e.deltaY / 300)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const block = (e: PointerEvent): [number, number] => {
    const rect = canvas.current!.getBoundingClientRect();
    return toBlock(view, size[0], size[1], e.clientX - rect.left, e.clientY - rect.top).map(Math.floor) as [number, number];
  };
  const move = (e: PointerEvent) => {
    const [x, z] = block(e);
    const d = drag.current;
    if (d?.pan) onView({ ...d.view, x: d.view.x - (e.clientX - d.px) / d.view.scale, z: d.view.z - (e.clientY - d.py) / d.view.scale });
    else if (d) onPick(d.from[0], d.from[1], x, z);
    const tx = Math.floor(x / TILE_BLOCKS);
    const tz = Math.floor(z / TILE_BLOCKS);
    const tile = tiles.current.get(`${tx},${tz}`);
    const i = (z - tz * TILE_BLOCKS) * TILE_BLOCKS + (x - tx * TILE_BLOCKS);
    const cell = tile && tile !== 'failed' ? tile.tile.cells[i]! : 0;
    setHover({ x, z, y: cell && tile && tile !== 'failed' ? tile.tile.heights[i]! : null, name: cell && tile && tile !== 'failed' ? tile.tile.names[cell - 1]! : null });
  };

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden rounded-lg bg-well">
      <canvas
        ref={canvas}
        role="img"
        aria-label={t('worldImport.map')}
        className={`absolute inset-0 h-full w-full touch-none ${panning ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
        data-testid="world-map"
        data-loading={loading}
        data-tiles={version}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { pan: panning || e.button !== 0, px: e.clientX, py: e.clientY, view, from: block(e) };
          if (!drag.current.pan) onPick(...drag.current.from, ...drag.current.from);
        }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => setHover(null)}
      />
      <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-end justify-between gap-2 text-xs">
        <span className="num truncate rounded-md bg-surface-2/90 px-2 py-1 text-fg-muted" data-testid="world-hover">
          {hover ? `X ${hover.x}  Z ${hover.z}${hover.y === null ? '' : `  Y ${hover.y}  ${hover.name}`}` : t('worldImport.mapHint')}
        </span>
        {(loading || view.scale < DETAIL_SCALE) && <span className="shrink-0 rounded-md bg-surface-2/90 px-2 py-1 text-fg-muted">{t(view.scale < DETAIL_SCALE ? 'worldImport.zoomIn' : 'worldImport.loadingMap')}</span>}
      </div>
    </div>
  );
}
