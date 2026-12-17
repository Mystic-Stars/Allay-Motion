// 整屏界面的底（第 2 批加入）：竖直渐变的蒙层、平铺的背景贴图（泥土、菜单底）、暗角。
// 死亡画面、游戏菜单、片尾滚动等用。只用 ctx 给的东西；update(t) 里只改它们给的句柄。
import type { SetupContext } from '@allay/template-sdk';
import type { Gui } from './gui-kit';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;
type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

/** 一个颜色：#RRGGBB 加不透明度 0–1 */
export interface Rgba {
  color: string;
  alpha: number;
}

/** 游戏里的 ARGB 整数（0xAARRGGBB）→ #RRGGBB 和 0–1 的不透明度 */
export function argb(value: number): Rgba {
  const v = value >>> 0;
  const hex = (v & 0xffffff).toString(16).padStart(6, '0').toUpperCase();
  return { color: `#${hex}`, alpha: ((v >>> 24) & 0xff) / 255 };
}

export interface Gradient {
  object: Object3D;
  setOpacity(a: number): void;
  dispose(): void;
}

/** 竖直渐变的矩形（界面像素；上边 top、下边 bottom 两种颜色，中间线性插值），一次绘制 */
export function gradientRect(ctx: SetupContext, gui: Gui, gx: number, gy: number, gw: number, gh: number, top: Rgba, bottom: Rgba, z = 0): Gradient {
  const { THREE } = ctx;
  const u = gui.unit;
  const x0 = gx * u;
  const x1 = (gx + gw) * u;
  const y0 = -gy * u;
  const y1 = -(gy + gh) * u;
  const c = new THREE.Color();
  const rgba = (v: Rgba) => {
    c.set(v.color);
    return [c.r, c.g, c.b, v.alpha];
  };
  const tc = rgba(top);
  const bc = rgba(bottom);
  const geometry = new THREE.BufferGeometry();
  // 左上、左下、右下、右上
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x0, y0, 0, x0, y1, 0, x1, y1, 0, x1, y0, 0]), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array([...tc, ...bc, ...bc, ...tc]), 4));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.position.z = z;
  gui.root.add(mesh);
  return {
    object: mesh,
    setOpacity(a) {
      material.opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export interface Tiled {
  object: Object3D;
  /** 平铺的偏移（界面像素，向下为正）：滚动的背景每帧改它 */
  setOffset(oy: number): void;
  setOpacity(a: number): void;
  dispose(): void;
}

/**
 * 平铺一张贴图铺满 gw × gh（界面像素）：每块 tile × tile 个界面像素，乘颜色 tint。
 * 不改引擎贴图的 wrapS / wrapT（引擎缓存里的贴图不能动），每一块是一个矩形；铺到区域外面一块，滚动时不露边
 * （区域就是整个舞台时，区域外的部分本来就在画外）。
 */
export function tiledRect(ctx: SetupContext, gui: Gui, texture: Texture, gx: number, gy: number, gw: number, gh: number, tile: number, tint: string, z = 0): Tiled {
  const cols = Math.ceil(gw / tile) + 1;
  const rows = Math.ceil(gh / tile) + 2;
  const quads = gui.quads(cols * rows, texture, z);
  for (let i = 0; i < cols * rows; i++) quads.color(i, tint);
  const place = (oy: number) => {
    // 偏移按一块取模：只有 0 到 tile 之间的部分要处理
    const o = ((oy % tile) + tile) % tile;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        quads.rect(i, gx + c * tile, gy + (r - 1) * tile + o, tile, tile);
        quads.uv(i, 0, 0, 1, 1);
      }
    }
    quads.commit();
  };
  place(0);
  return {
    object: quads.object,
    setOffset: place,
    setOpacity: (a) => quads.setOpacity(a),
    dispose: () => quads.dispose(),
  };
}

export interface Vignette {
  object: Object3D;
  setStrength(k: number): void;
  dispose(): void;
}

/**
 * 黑色压暗层的不透明度换算：要在 sRGB 上把底色乘以 (1 − k)（游戏的做法），而引擎在线性空间里混合，
 * 压在模板自己的不透明底上时不透明度要用 1 − (1 − k)^2.2。压在用户视频上时不换算：导出的是直通 alpha，
 * 剪辑软件按 sRGB 合成（docs/05-export.md 5.4）
 */
export const linearDarkenAlpha = (k: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 2.2);

/**
 * 暗角：游戏用 misc/vignette 按“目标 × (1 − 贴图颜色)”的混合压暗四周。引擎只用普通混合，这里画成黑色、
 * 不透明度 = 贴图的亮度（sRGB 值）× 强度，压暗的效果相同；overOwnBackground 时按 linearDarkenAlpha 换算（压在模板自己的底上）。贴图由调用方取（可选贴图，缺了就不画）。
 */
export function vignette(ctx: SetupContext, gui: Gui, texture: Texture, gw: number, gh: number, z = 0, overOwnBackground = false): Vignette {
  const { THREE } = ctx;
  const u = gui.unit;
  const geometry = new THREE.PlaneGeometry(gw * u, gh * u);
  const uniforms = { uMap: { value: texture }, uStrength: { value: 1 }, uOwn: { value: overOwnBackground ? 1 : 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // 贴图按 sRGB 读进来、采样得到的是线性值；游戏的混合按贴图里存的 sRGB 值算，所以换回 sRGB 再当不透明度
    fragmentShader:
      'uniform sampler2D uMap; uniform float uStrength; uniform float uOwn; float linearDarkenAlpha(float k) { return 1.0 - pow(1.0 - k, 2.2); } varying vec2 vUv; void main() { float k = clamp(pow(max(texture2D(uMap, vUv).r, 0.0), 1.0 / 2.2) * uStrength, 0.0, 1.0); gl_FragColor = vec4(0.0, 0.0, 0.0, uOwn > 0.5 ? linearDarkenAlpha(k) : k); }',
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  gui.put(mesh, gw / 2, gh / 2, z);
  return {
    object: mesh,
    setStrength(k) {
      uniforms.uStrength.value = Math.max(0, Number.isFinite(k) ? k : 0);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
