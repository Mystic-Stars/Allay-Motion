// 人物介绍共用舞台。坐标从左上角起算，玩家以脚底定位，物品以中心定位。
import type { PlayerSkin, SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, skinOf, str } from './gui-kit';
import { GLSL_NOISE } from './shader-kit';
import { showcase } from './showcase';

export function rise(f: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (f - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function stageFor(ctx: SetupContext, enter: number, leave: number, lastIndex: number) {
  const { THREE, params, stage } = ctx;
  const s = showcase(ctx, { inStart: 1, inEnd: enter, outStart: leave, outEnd: lastIndex - 1 });
  const frame = { value: 0 }, open = { value: 0 };
  const accent = str(params.accent, '#FFFFFF');
  const uniforms = {
    frame, open, accent: { value: new THREE.Color(accent) }, solid: { value: bool(params.solid, false) },
    size: { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) },
  };
  // 实底仅控制铺满画面的颜色。另用写深度、不写色的前景片裁掉揭幕范围之外的所有图层。
  function scenery(paint: string, limit = 'length(p-vec2(320.,180.))/length(size*.5)') {
    const header = `varying vec2 screen;
      uniform vec2 size; uniform vec3 accent; uniform bool solid; uniform float frame, open;
      ${GLSL_NOISE}
      void main(){vec2 p=(screen-.5)*size+vec2(320.,180.);`;
    s.backdrop(`${header}
      vec3 c=vec3(0.); float a=0.;
      ${paint}
      gl_FragColor=vec4(c,solid ? 1. : a);
    }`, uniforms).renderOrder = -200;
    s.backdrop(`${header}
      if(open>=1. || (${limit})<open) discard;
      gl_FragColor=vec4(0.);
    }`, uniforms, true);
  }
  function group(x: number, y: number, z = 0) { return s.group(x - 320, y - 180, z); }
  function ink(count: number, x = 0, y = 0, z = -300) {
    const layer = s.keep(s.quads(count, null));
    const holder = group(x, y, z);
    holder.add(layer.object);
    let i = 0;
    function rect(l: number, t: number, w: number, h: number, color: string, alpha = 1) {
      layer.rect(i, l, t, w, h);
      layer.color(i++, color, alpha);
    }
    function box(l: number, t: number, w: number, h: number, color: string, alpha = 1) {
      rect(l, t, w, 1, color, alpha); rect(l, t + h - 1, w, 1, color, alpha);
      rect(l, t + 1, 1, h - 2, color, alpha); rect(l + w - 1, t + 1, 1, h - 2, color, alpha);
    }
    return { holder, layer, rect, box };
  }
  function label(key: string, x: number, y: number, size: number, width: number,
    color = str(params.titleColor, '#FFFFFF'), align: 'left' | 'center' | 'right' = 'center', text?: string) {
    // 先按舞台上的实际字号栅格化，缩回局部坐标时同时保留宽度限制。
    const k = Math.max(1, s.fit);
    const l = s.label(s.root, key, x - 320, y - 180, size * k, width * k, color, align, text, 'font');
    l.line.object.scale.multiplyScalar(1 / k);
    l.holder.position.z = 540;
    return l;
  }
  function skin(key: string): PlayerSkin {
    return skinOf(params[key]);
  }
  async function actor(x: number, feet: number, height: number, key = 'skin', z = 0) {
    const holder = group(x, feet, z);
    const player = await ctx.resources.player(skin(key), { optional: true });
    if (player) {
      player.object.scale.setScalar(height / 2);
      holder.add(player.object);
    }
    return { holder, player };
  }
  async function item(key: string, x: number, y: number, size: number, view: 'gui' | 'model') {
    const id = str(params[key], '').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const holder = group(x, y, 340);
    if (handle) {
      const obj = handle.single({ view, glint: bool(params.glint, false) });
      obj.scale.setScalar(size);
      holder.add(obj);
    }
    return holder;
  }
  return { ...s, ctx, group, label, actor, item, skin, ink, scenery, accent, frame, open };
}

/** lastIndex 是含透明端点的最后一帧编号。自定义圆窗也受首末帧的曝光余量限制。 */
export function portrait(enter: number, leave: number, lastIndex: number,
  setup: (stage: ReturnType<typeof stageFor>) => Promise<(f: number, open: number) => void>,
  closing = (f: number) => 1 - rise(f, leave, lastIndex - 1)): TemplateModule {
  return {
    async setup(ctx) {
      const s = stageFor(ctx, enter, leave, lastIndex);
      const animate = await setup(s);
      s.cue(Math.round(enter / 2));
      s.cue(leave);
      return {
        duration: s.duration, cutTime: null, dispose: s.dispose,
        update(t) {
          const { f, visible } = s.sample(t);
          s.frame.value = f;
          s.open.value = rise(f, 1, enter) * closing(f);
          s.root.visible = visible && s.open.value > 0;
          animate(f, s.open.value);
        },
      };
    },
  };
}
