// 地下城界面的面板拼法（docs/template-catalog-dungeons.md 2.7）：内置层的自建九宫格贴图（线性过滤，P-D1、P-D7）
// 加可选的柔光（P-D4）。自建素材随应用分发，正常总在；万一缺了（开发时没生成、被资源包盖坏）画纯色的暗面板，不抛错、不记警告。
// 只在 setup 里建；update(t) 里只调句柄的 setSize / setOpacity。
import type { SetupContext } from '@allay/template-sdk';
import { glowSprite, glowTexture, type GlowHandle } from './glow';

type Three = SetupContext['THREE'];
type Group = InstanceType<Three['Group']>;
type Texture = InstanceType<Three['Texture']>;

/** D1 用到的自建面板贴图（scripts/dungeons-pack/textures.ts 生成；九宫格边宽写在 .mcmeta 里） */
export const PANEL_TEXTURES = {
  hudBar: 'allay:dungeons/hud/bar_panel',
  counter: 'allay:dungeons/hud/counter_back',
  artifactSlot: 'allay:dungeons/hud/artifact_slot',
  keyCap: 'allay:dungeons/hud/key_cap',
  soulGaugeFrame: 'allay:dungeons/hud/soul_gauge_frame',
} as const;

/** 缺贴图时面板的纯色（和自建面板的暗底同色系） */
export const PANEL_FALLBACK = '#221d19';

export interface PanelOptions {
  /** 设计单位 */
  width: number;
  height: number;
  /** 一个贴图像素是多少设计单位（九宫格的边按它放大；参考画面下 1 贴图像素 = 1 参考像素时就是 RefBlock.k） */
  pixelSize: number;
  /** 柔光的颜色；不给就不画光 */
  glow?: string;
  /** 柔光比面板四周多出去多少，设计单位 */
  glowSpread?: number;
}

export interface PanelHandle {
  object: Group;
  setSize(width: number, height: number): void;
  setOpacity(a: number): void;
  /** 柔光的不透明度（没有柔光时什么也不做） */
  setGlow(a: number): void;
}

/** 取自建面板贴图（线性过滤，可选）：缺了返回 null */
export function panelTexture(ctx: SetupContext, id: string): Promise<Texture | null> {
  return ctx.resources.texture(id, { optional: true, filter: 'linear' });
}

/**
 * 一块面板：tex 是 panelTexture 取到的贴图（九宫格），null 时画纯色。中心在原点。
 * 柔光是一个拉伸成面板形状的光晕，画在面板后面
 */
export function createPanel(ctx: SetupContext, tex: Texture | null, opts: PanelOptions): PanelHandle {
  const { THREE } = ctx;
  const group = new THREE.Group();
  let glow: GlowHandle | null = null;
  const spread = opts.glowSpread ?? 24;
  if (opts.glow) {
    glow = glowSprite(ctx, glowTexture(ctx, 64, 0.55), opts.glow, 1);
    group.add(glow.mesh);
  }
  let setBody: (w: number, h: number) => void;
  let fadeBody: (a: number) => void;
  if (tex) {
    const sprite = ctx.sprite.create(tex, { pixelSize: opts.pixelSize });
    group.add(sprite.object);
    setBody = (w, h) => sprite.setSize(w, h);
    fadeBody = (a) => sprite.setOpacity(a);
  } else {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(PANEL_FALLBACK), transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    group.add(mesh);
    setBody = (w, h) => mesh.scale.set(Math.max(1e-3, w), Math.max(1e-3, h), 1);
    fadeBody = (a) => {
      mat.opacity = a;
    };
  }
  let opacity = 1;
  let glowLevel = 1;
  const setSize = (w: number, h: number) => {
    setBody(w, h);
    glow?.mesh.scale.set(w + 2 * spread, h + 2 * spread, 1);
  };
  const apply = () => {
    fadeBody(opacity);
    glow?.setOpacity(opacity * glowLevel);
  };
  setSize(opts.width, opts.height);
  apply();
  return {
    object: group,
    setSize,
    setOpacity: (a) => {
      opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
      apply();
    },
    setGlow: (a) => {
      glowLevel = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
      apply();
    },
  };
}
