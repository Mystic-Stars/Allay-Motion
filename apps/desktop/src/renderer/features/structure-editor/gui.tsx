// 第一人称界面（快捷栏、创造模式物品栏）共用的小件：按界面像素摆的原版贴图、原版字体的文字、物品格（图标和数量）。
// 坐标都是游戏的界面像素（左上为原点），u 是一个界面像素的 CSS 尺寸。依据：游戏 26.1.2 代码（本机核对）。
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from 'react';
import { stackKey } from '@allay/assets';
import { BlockIcon } from './BlockPalette';
import { itemIcon } from './icons';
import { useResourceStore } from '../../stores/resourceStore';
import { armorKindOf, OFFHAND, type Stack } from './inventory';

const spriteCache = new Map<string, Promise<string | null>>();
let spriteStamp = '';

/** 原版层的界面贴图（gui/sprites/...）的图片地址；取不到（或 id 为 null）为 null */
export function useGuiSprite(id: string | null): string | null {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    if (stamp !== spriteStamp) {
      spriteStamp = stamp;
      spriteCache.clear();
    }
    let p = spriteCache.get(id);
    if (!p) {
      p = window.allay.resources
        .readTexture(id)
        .then((r) => (r ? URL.createObjectURL(new Blob([r.png.slice()], { type: 'image/png' })) : null))
        .catch(() => null);
      spriteCache.set(id, p);
    }
    let alive = true;
    void p.then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [id, stamp]);
  return url;
}

export type RenderLabel = (text: string, color?: string, shadow?: boolean) => Promise<{ bitmap: ImageBitmap; width: number; height: number; scale: number; pad: number } | null>;

export type RenderPlayer = (opts: { w: number; h: number; guiScale: number; size: number; mx: number; my: number; age: number }) => Promise<ImageBitmap | null>;

/** 视口 Worker 画背包里的玩家（Viewport 提供） */
export const PlayerContext = createContext<RenderPlayer | null>(null);

/** 视口 Worker 的原版字体渲染（Viewport 提供） */
export const LabelContext = createContext<RenderLabel | null>(null);

const labelCache = new Map<string, Promise<{ url: string; w: number; h: number; scale: number; pad: number } | null>>();

/** 一行原版字体的字（画成图片缓存住）；x、y 是字的左上角（界面像素） */
export function GameText({ text, x, y, u, color = '#FFFFFF', shadow = true, style, testId }: { text: string; x: number; y: number; u: number; color?: string; shadow?: boolean; style?: CSSProperties; testId?: string }) {
  const render = useContext(LabelContext);
  const [img, setImg] = useState<{ url: string; w: number; h: number; scale: number; pad: number } | null>(null);
  useEffect(() => {
    if (!render || !text) return;
    const key = `${color}|${shadow ? 1 : 0}|${text}`;
    let p = labelCache.get(key);
    if (!p) {
      p = render(text, color, shadow).then(async (r) => {
        if (!r) return null;
        const c = new OffscreenCanvas(r.width, r.height);
        c.getContext('2d')?.drawImage(r.bitmap, 0, 0);
        r.bitmap.close();
        const blob = await c.convertToBlob({ type: 'image/png' });
        return { url: URL.createObjectURL(blob), w: r.width, h: r.height, scale: r.scale, pad: r.pad };
      });
      labelCache.set(key, p);
    }
    let alive = true;
    void p.then((v) => alive && setImg(v));
    return () => {
      alive = false;
    };
  }, [render, text, color, shadow]);
  if (!img) return null;
  // 图四周有投影、描边留的边（子像素）：字本身从 pad 开始
  const pad = img.pad / img.scale;
  return (
    <img
      src={img.url}
      alt={text}
      draggable={false}
      className="pointer-events-none absolute [image-rendering:pixelated]"
      style={{ left: (x - pad) * u, top: (y - pad) * u, width: (img.w / img.scale) * u, height: (img.h / img.scale) * u, ...style }}
      data-testid={testId}
    />
  );
}

/** 文字的宽度（界面像素）：要先画一次；画好前为 null */
export function useGameTextWidth(text: string): number | null {
  const render = useContext(LabelContext);
  const [w, setW] = useState<number | null>(text ? null : 0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    if (!text) {
      setW(0);
      return;
    }
    if (!render) return;
    void render(text, '#FFFFFF', false).then((r) => {
      if (!r || !alive.current) return;
      setW((r.width - 2 * r.pad) / r.scale);
      r.bitmap.close();
    });
    return () => {
      alive.current = false;
    };
  }, [render, text]);
  return w;
}

/**
 * 一叠东西的图标：按物品模型画（icons.ts 的 itemIcon）；只有特殊模型的物品（床、箱子、旗帜、头颅这些）画不出来，退回方块图标
 */
export function ItemIcon({ stack, size }: { stack: Stack; size: number }) {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'pending' | 'drawn' | 'fallback'>('pending');
  const key = stackKey(stack);
  // 按屏幕像素画（界面像素 × 设备像素比），画布和显示一样大，不缩放
  const px = Math.max(16, Math.round(size * (window.devicePixelRatio || 1)));
  useEffect(() => {
    let alive = true;
    setState('pending');
    // 换了东西：先清掉上一个的图
    const old = ref.current;
    old?.getContext('2d')?.clearRect(0, 0, old.width, old.height);
    void itemIcon(stack, px).then((icon) => {
      if (!alive) return;
      const c = ref.current;
      const g = c?.getContext('2d');
      if (!icon || !c || !g) return setState('fallback');
      g.clearRect(0, 0, c.width, c.height);
      g.imageSmoothingEnabled = false;
      g.drawImage(icon.sheet, icon.x, icon.y, icon.size, icon.size, 0, 0, c.width, c.height);
      setState('drawn');
    });
    return () => {
      alive = false;
    };
    // stack 按 key 比较（同一种东西换了对象不重画）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stamp, px]);
  // 画布一直挂着：缓存里已有的图标会在 React 重新渲染之前就到，画布不在时会被误判成画不出来
  return (
    <>
      <canvas ref={ref} width={px} height={px} style={{ width: size, height: size, display: state === 'fallback' ? 'none' : undefined }} aria-hidden="true" data-icon={state} />
      {state === 'fallback' && <BlockIcon id={stack.id} size={size} />}
    </>
  );
}

/** 物品格里的东西：16 × 16 的图标；数量大于 1 时右下角白字带投影（左上角在 x + 17 − 字宽, y + 9） */
export function ItemStackView({ stack, x, y, u, testId }: { stack: Stack; x: number; y: number; u: number; testId?: string }) {
  const count = stack.count > 1 ? String(stack.count) : '';
  const w = useGameTextWidth(count);
  return (
    <>
      <div className="pointer-events-none absolute" style={{ left: x * u, top: y * u, width: 16 * u, height: 16 * u }} data-testid={testId} data-item={stack.id} data-count={stack.count} data-components={stack.components ? JSON.stringify(stack.components) : undefined}>
        <ItemIcon stack={stack} size={16 * u} />
      </div>
      {count && w !== null && <GameText text={count} x={x + 19 - 2 - w} y={y + 6 + 3} u={u} />}
    </>
  );
}

/** 按界面像素摆一张原版贴图（像素不平滑）；src 为 null 时不画 */
export function GuiImage({ src, x, y, w, h, u, crop, testId }: { src: string | null; x: number; y: number; w: number; h: number; u: number; crop?: { sw: number; sh: number }; testId?: string }) {
  if (!src) return null;
  // crop：只取贴图左上 w × h（贴图本身 sw × sh），用背景定位实现
  if (crop)
    return (
      <div
        className="pointer-events-none absolute [image-rendering:pixelated]"
        style={{ left: x * u, top: y * u, width: w * u, height: h * u, backgroundImage: `url(${src})`, backgroundSize: `${crop.sw * u}px ${crop.sh * u}px`, backgroundPosition: '0 0', backgroundRepeat: 'no-repeat' }}
        data-testid={testId}
      />
    );
  return <img src={src} alt="" draggable={false} className="pointer-events-none absolute [image-rendering:pixelated]" style={{ left: x * u, top: y * u, width: w * u, height: h * u }} data-testid={testId} />;
}

const EMPTY_ICON = { head: 'helmet', chest: 'chestplate', legs: 'leggings', feet: 'boots' } as const;

/** 空的盔甲格、副手格里的图标（游戏的 Slot.getNoItemIcon：container/slot/helmet 等），别的格不画 */
export function EmptySlotIcon({ index, x, y, u }: { index: number; x: number; y: number; u: number }) {
  const kind = armorKindOf(index);
  const name = kind ? EMPTY_ICON[kind] : index === OFFHAND ? 'shield' : null;
  const src = useGuiSprite(name ? `minecraft:gui/sprites/container/slot/${name}` : null);
  return name ? <GuiImage src={src} x={x} y={y} w={16} h={16} u={u} /> : null;
}

/**
 * 背包里的玩家：框 (x0, y0)–(x1, y1)（界面像素），实体大小 size，跟着鼠标（界面像素，相对屏幕左上角）转，手臂一直轻微摆动。
 * 每一帧在视口 Worker 里画一张小图贴上去（上一张没画完就不叫下一张）
 */
export function PlayerInInventory({ x0, y0, x1, y1, size, u, guiScale, mouse }: { x0: number; y0: number; x1: number; y1: number; size: number; u: number; guiScale: number; mouse: { x: number; y: number } | null }) {
  const render = useContext(PlayerContext);
  const ref = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef(mouse);
  mouseRef.current = mouse;
  useEffect(() => {
    if (!render) return;
    let alive = true;
    let raf = 0;
    const t0 = performance.now();
    const frame = async () => {
      const m = mouseRef.current;
      // 游戏里鼠标不在窗口时用上一次的位置；这里没有鼠标时当它在框的中心
      const mx = m ? m.x - x0 : (x1 - x0) / 2;
      const my = m ? m.y - y0 : (y1 - y0) / 2;
      const bmp = await render({ w: x1 - x0, h: y1 - y0, guiScale, size, mx, my, age: (performance.now() - t0) / 50 });
      if (!alive) {
        bmp?.close();
        return;
      }
      const c = ref.current;
      if (bmp && c) {
        if (c.width !== bmp.width || c.height !== bmp.height) {
          c.width = bmp.width;
          c.height = bmp.height;
        }
        const g = c.getContext('2d');
        g?.clearRect(0, 0, c.width, c.height);
        g?.drawImage(bmp, 0, 0);
      }
      bmp?.close();
      raf = requestAnimationFrame(() => void frame());
    };
    void frame();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [render, x0, y0, x1, y1, size, guiScale]);
  return <canvas ref={ref} className="pointer-events-none absolute [image-rendering:pixelated]" style={{ left: x0 * u, top: y0 * u, width: (x1 - x0) * u, height: (y1 - y0) * u }} data-testid="inventory-player" />;
}
