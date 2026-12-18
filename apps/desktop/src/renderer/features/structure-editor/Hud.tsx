// 第一人称的快捷栏（和游戏一样的位置、贴图、选中框、切换时上方的物品名）。依据：游戏 26.1.2 代码（本机核对），只写数值：
// - 界面缩放：按视口大小取整数倍（每放大一倍要有 320 × 240 个界面像素放得下），和准星一样；
// - 快捷栏 182 × 22 界面像素，底边贴着视口底，水平居中；选中框 24 × 23，左上角在 (中心 − 92 + 20 × 格, 底 − 23)；
// - 第 i 格的物品 16 × 16，左上角在 (中心 − 88 + 20 × i, 底 − 19)；
// - 物品名：白字带投影、不加底，创造模式下顶边在底 − 45，切换后显示 40 tick，最后 10 tick 淡出。
// 贴图运行时从资源栈取（gui/sprites/hud/hotbar、hotbar_selection，资源包可以覆盖），不打包；没有原版层时第一人称不可用（availability.ts）。
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ItemStackView, useGuiSprite } from './gui';
import { recordLabel } from './debug';
import { guiLayout } from './gui-scale';
import { stackKey } from '@allay/assets';
import { styledName, useGameLang } from './item-names';
import { HOTBAR_SIZE, itemNameAlpha, useInventory } from './inventory';


type RenderLabel = (text: string, color?: string) => Promise<{ bitmap: ImageBitmap; width: number; height: number; scale: number; pad: number } | null>;

/** 一个界面贴图：按界面像素的位置（左上为原点）和大小摆，像素不平滑。没有纯色退路（用户 2026-12-08）：贴图还没取到时不画 */
function Sprite({ url, x, y, w, h, u, testId }: { url: string | null; x: number; y: number; w: number; h: number; u: number; testId?: string }) {
  if (!url) return null;
  return <img src={url} alt="" draggable={false} className="pointer-events-none absolute [image-rendering:pixelated]" style={{ left: x * u, top: y * u, width: w * u, height: h * u }} data-testid={testId} />;
}

/** 快捷栏（第一人称时显示）。size 是视口的 CSS 尺寸 */
export function HotbarHud({ size, renderLabel }: { size: { width: number; height: number }; renderLabel: RenderLabel }) {
  const { i18n } = useTranslation();
  const slots = useInventory((s) => s.slots);
  const selected = useInventory((s) => s.selected);
  const changedAt = useInventory((s) => s.changedAt);
  const bar = useGuiSprite('minecraft:gui/sprites/hud/hotbar');
  const sel = useGuiSprite('minecraft:gui/sprites/hud/hotbar_selection');
  const dpr = window.devicePixelRatio || 1;
  // 一个界面像素的 CSS 尺寸；界面宽高和游戏一样取整
  const { u, width: guiWidth, height: guiHeight } = guiLayout(size.width, size.height, dpr);
  const left = Math.floor(guiWidth / 2) - 91;
  const held = slots[selected] ?? null;
  const lang = useGameLang();
  const heldName = held ? styledName(held, lang, i18n.language) : null;
  // 物品格的 y 用左上为原点的界面像素：底 − 19
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="structure-editor-hotbar">
      <Sprite url={bar} x={left} y={guiHeight - 22} w={182} h={22} u={u} testId="hotbar-bar" />
      <Sprite url={sel} x={left - 1 + selected * 20} y={guiHeight - 23} w={24} h={23} u={u} testId="hotbar-selection" />
      {Array.from({ length: HOTBAR_SIZE }, (_, i) => {
        const stack = slots[i];
        return stack ? <ItemStackView key={i} stack={stack} x={left + 3 + i * 20} y={guiHeight - 19} u={u} testId={`hotbar-slot-${i}`} /> : null;
      })}
      {held && heldName && <HeldName key={`${stackKey(held)}-${changedAt}`} name={heldName.text} color={heldName.color} changedAt={changedAt} u={u} guiHeight={guiHeight} renderLabel={renderLabel} />}
    </div>
  );
}

/** 快捷栏上方的物品名：40 tick 后消失，最后 10 tick 淡出 */
function HeldName({ name, color, changedAt, u, guiHeight, renderLabel }: { name: string; color: string; changedAt: number; u: number; guiHeight: number; renderLabel: RenderLabel }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number; scale: number } | null>(null);
  const [alpha, setAlpha] = useState(changedAt === -Infinity ? 0 : 1);
  useEffect(() => {
    let alive = true;
    const t0 = performance.now();
    void renderLabel(name, color).then((r) => {
      recordLabel(name, performance.now() - t0, !!r);
      const c = ref.current;
      if (!alive || !r || !c) return;
      c.width = r.width;
      c.height = r.height;
      c.getContext('2d')?.drawImage(r.bitmap, 0, 0);
      r.bitmap.close();
      setDims({ w: r.width, h: r.height, scale: r.scale });
    });
    return () => {
      alive = false;
    };
  }, [name, color, renderLabel]);
  useEffect(() => {
    if (changedAt === -Infinity) return;
    let raf = 0;
    const tick = () => {
      const a = itemNameAlpha((performance.now() - changedAt) / 50);
      setAlpha(a);
      if (a > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [changedAt]);
  const w = dims ? (dims.w / dims.scale) * u : 0;
  const h = dims ? (dims.h / dims.scale) * u : 0;
  // 顶边在 界面高 − 45（创造模式）
  return (
    <canvas
      ref={ref}
      aria-label={name}
      className="pointer-events-none absolute left-1/2 [image-rendering:pixelated]"
      style={{ width: w, height: h, top: (guiHeight - 45) * u, transform: 'translateX(-50%)', opacity: alpha, visibility: dims ? 'visible' : 'hidden' }}
      data-testid="hotbar-item-name"
    />
  );
}
