import { bool, num, str } from '../../_lib/src/gui-kit';
import type { Drawing, Node } from './drawing';
import { cardCenter, type Layout } from './layout';
import { CARD_FRAMES, cardAt, clamp, type panelAt, phase, smooth } from './motion';

// 第四格是界面里的半颗心，容器轮廓向右下逐层偏移做出可见的黑边。
// 两张精灵都由资源栈提供，任何一层缺失时保留槽位。
async function heart(d: Drawing, parent: Node) {
  const { ctx } = d;
  const [base, life] = await Promise.all(['heartContainer', 'halfHeart'].map(async key => {
    const id = str(ctx.params[key], '');
    return id ? ctx.resources.texture(id, { optional: true }) : null;
  }));
  if (!base || !life) return false;
  for (let i = 0; i < 6; i++) {
    const sprite = ctx.sprite.create(i === 5 ? life : base);
    sprite.setSize(51, 43);
    sprite.object.position.set(1.2 - 1.1 * i, -1.2 + 1.2 * i, i);
    sprite.object.renderOrder = i + 1;
    parent.add(sprite.object);
  }
  parent.rotation.set(-0.12, -0.28, -0.07);
  // 轻微斜切使心尖偏左，右侧轮廓仍保留整格台阶。
  parent.updateMatrix();
  parent.matrix.elements[4] = 0.33;
  parent.matrixAutoUpdate = false;
  return true;
}

async function reward(d: Drawing, parent: Node, i: number) {
  const { ctx } = d;
  const content = d.group(parent);
  if (i === 3 && bool(ctx.params.useHeart, true)) return heart(d, content);
  const id = str(ctx.params[`item${i + 1}`], '');
  const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
  if (!handle) return false;
  const model = handle.single({ view: 'model' });
  content.add(model);
  if (handle.kind === 'block') {
    model.rotation.set(0.46, -0.62, 0, 'XYZ');
    model.scale.setScalar(31);
    return true;
  }
  // 长形模组武器用斜向的原版弩，先旋平，再沿长轴伸展，最后向右下压。
  if (i === 0) {
    model.rotation.z = -Math.PI / 4;
    model.scale.set(59, 59, 94);
    content.scale.set(1.21, 0.36, 1);
    content.rotation.set(-0.28, 0.03, -0.29, 'ZYX');
    content.position.set(-3.2, -1.2, 0);
  } else {
    // 侧面从右下方露出，按原片里图腾、苹果的投影方向倾斜。
    model.rotation.set(-0.38, -0.37, -0.12, 'ZYX');
    model.scale.set(i === 1 ? 55 : 54, 52, 187);
    content.updateMatrix();
    content.matrix.elements[4] = 0.22;
    content.matrixAutoUpdate = false;
  }
  return true;
}

async function makeCard(d: Drawing, parent: Node, l: Layout, i: number, chosen: boolean) {
  const { ctx, group, label, plane } = d;
  const { THREE, params } = ctx;
  const index = i + 1;
  const slot = cardCenter(l.wide, i);
  const center = group(parent, slot.x);
  const hue = { value: 0 };
  const iconAmount = { value: 0 };
  const shape = { value: new THREE.Vector2(86, 140.6) };
  const card = plane(center, 86, 140.6, CARD, { hue, shape, iconAmount, kind: { value: i } }, -7, -65);
  const contents = group(center);
  const icon = group(contents, 0, -8.5);
  const hasReward = await reward(d, icon, i);
  const fallback = hasReward ? null : label(icon, 'missing', 0, 0, {
    width: 36, height: 36, text: '?', font: 'priceFont', color: '#fff3d2', shadow: true,
  });
  const name = label(contents, `reward${index}`, -1, -54.9,
    { width: [49, 38, 58, 57][i]!, height: 17.2, bold: true, shadow: true, fit: true, reveal: true });
  const key = `detail${index}`;
  const words = str(params[key], '').split(/\r?\n/u).slice(0, 2);
  const lines = words.map((text, row) => label(contents, key, 0, (i === 3 ? 29 : 27.3) + (row - (words.length - 1) / 2) * 7.2,
    { text, width: 68, height: 10.5, reveal: true }));
  const tier = i === 3 ? label(contents, 'tier', 0, 18.5, { width: 30, height: 4.6, reveal: true }) : null;
  const price = str(params.currency, '$') + String(Math.round(num(params[`amount${index}`], 0)));
  const cost = label(contents, 'currency', -1.3, 49.7, {
    text: price, width: Math.min(69, 14.2 * [...price].length), height: 33.6,
    font: 'priceFont', reveal: true, fit: true,
  });
  const green = new THREE.Color('#73e96a');
  const textColor = new THREE.Color();
  return (f: number) => {
    const state = cardAt(f, CARD_FRAMES[i]!, chosen);
    center.visible = state.visible;
    center.position.y = -(slot.y + state.centerY);
    card.scale.set(state.width / 86, state.height / 140.6, 1);
    shape.value.set(Math.max(1, state.width), Math.max(1, state.height));
    hue.value = state.green;
    iconAmount.value = state.icon;
    contents.scale.setScalar(state.press);
    icon.visible = state.icon > 0;
    icon.scale.setScalar(state.icon);
    if (fallback) fallback.line.setOpacity(0.8);
    textColor.set('#ffffff').lerp(green, state.green);
    name.holder.position.x = -1 + 0.36 * (1 - state.name) * name.width;
    name.show(state.name, phase(state.name, 0, 0.24));
    name.tint(textColor);
    for (const line of lines) {
      line.show(state.detail, phase(state.detail, 0, 0.24));
      line.tint(textColor);
    }
    tier?.show(state.detail, state.detail);
    cost.holder.position.x = -1.3 + 0.31 * (1 - state.price) * cost.width;
    cost.show(state.price, phase(state.price, 0.03, 0.57));
    cost.tint(textColor);
  };
}

export async function donations(d: Drawing, root: Node, l: Layout, chosen: number) {
  const { ctx, group, plane, label } = d;
  const { modal, unit } = l;
  // 预合成留出软阴影。面板、文字和有深度的模型一起退场，不会透出重叠的多层轮廓。
  const density = unit * modal.scale;
  const composite = ctx.compositions.create({
    width: (modal.width + 48) * density, height: (modal.height + 48) * density,
  });
  const body = group(composite.scene, 0, -modal.height / 2 * density);
  body.scale.setScalar(density);
  const holder = group(root, modal.x, modal.y, 320);
  composite.object.scale.setScalar(1 / unit);
  composite.object.renderOrder = 30;
  holder.add(composite.object);
  const gray = { value: 9 }, badge = { value: 0 };
  const panel = plane(body, modal.width + 48, modal.height + 48, PANEL, { gray, badge }, -12, -140);
  panel.position.y = -modal.height / 2;
  const headX = -modal.width / 2 + 45.5;
  const title = label(body, 'heading', headX, 22.8, { width: 90.8, height: 14.3,
    align: 'left', reveal: true, fit: true });
  const animate = await Promise.all(CARD_FRAMES.map((_, i) => makeCard(d, body, l, i, i === chosen)));
  return (f: number, state: ReturnType<typeof panelAt>) => {
    const y = modal.y + (state.top + 108.65 - 180) * modal.scale;
    holder.position.y = -y;
    holder.visible = state.opacity > 0;
    composite.setOpacity(state.opacity);
    gray.value = state.gray;
    badge.value = smooth(phase(f, 154, 169));
    title.holder.position.x = headX + 80 * (1 - state.title);
    title.show(state.title, clamp(state.title * 6));
    for (const update of animate) update(f);
    return y;
  };
}

const PANEL = /* glsl */ `
  uniform float gray,badge;
  void main() {
    vec2 q=p-extent*.5;
    vec2 h=extent*.5-24.;
    float d=rect(q,h,17.65);
    float shadow=rect(q-vec2(0.,4.),h,17.65);
    float a=ink(d-.48);
    float shade=.66*exp(-max(0.,shadow)*.17);
    float down=smoothstep(-.5,1.,q.y/h.y);
    float corner=max(0.,1.-length(q+h)/103.)+max(0.,1.-length(q-h)/103.);
    vec3 c=vec3(gray+down*8.+32.*corner*corner);
    c=mix(c,vec3(254.),ink(abs(d)-.52));
    c=mix(c,vec3(255.),badge*bubble((q+h-vec2(30.7,23.))/max(.002,badge*1.1)));
    gl_FragColor=vec4(lin(c)*a,max(a,shade));
  }
`;

const CARD = /* glsl */ `
  uniform vec2 shape;
  uniform float hue,kind,iconAmount;
  void main() {
    vec2 q=(p/extent-.5)*shape;
    vec2 factor=vec2(1.,.70);
    float edge=rect(factor*q,factor*shape*.5,min(7.,shape.x*.45));
    float t=clamp(q.y/140.6+.5,0.,1.);
    float corner=exp(-length((q+shape*.5)/vec2(28.,43.)));
    vec3 c;
    if(kind<.5) {
      c=mix(vec3(46,117,251),vec3(12,52,131),smoothstep(.10,.68,t));
      c+=vec3(93,78,12)*corner;
      vec3 green=mix(vec3(22,89,52),vec3(9,42,19),smoothstep(.1,.76,t));
      c=mix(c,green+vec3(54,58,12)*corner,hue);
    } else if(kind<2.5) {
      c=mix(vec3(255,167,36),vec3(141,92,26),1.-pow(1.-t,1.53));
      c+=vec3(32,19,13)*corner;
    } else {
      c=mix(vec3(252,38,39),vec3(112,15,15),smoothstep(.0,.83,t));
      c+=vec3(13,60,58)*corner;
    }
    vec2 line=abs(mod(q+vec2(4.2,4.3),8.33)-4.165);
    float grid=1.-smoothstep(.07,.79,min(line.x,line.y));
    c+=vec3(7.)*grid*(1.-.43*hue);
    float rim=ink(abs(edge+.76)-.43);
    c+=rim*(vec3(10.)+vec3(149.)*corner);
    float glint=ink(abs(edge+1.04)-.31)*smoothstep(.28,.90,corner);
    c=mix(c,vec3(255.),glint);
    vec2 delta=(p-vec2(43.,61.))/max(.02,iconAmount);
    if(kind<.5) delta.y-=.31*delta.x;
    vec2 radius=kind<.5?vec2(35.,7.):vec2(20.,20.);
    float occlusion=exp(-dot(delta/radius,delta/radius)*.94);
    c*=1.-.68*occlusion;
    gl_FragColor=vec4(lin(c),ink(edge));
  }
`;
