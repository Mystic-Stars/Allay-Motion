import type { TemplateModule } from '@allay/template-sdk';
import { backdrop } from './backdrop';
import { heading } from './heading';
import { lowerEdgeAt, revealFragment } from './star-reveal';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { trackedItem } from '../../_lib/src/item-track';
import { recipeClock } from '../../_lib/src/recipe-grid';
import {
  CUES, FRAME, frameAt, ITEM_HEIGHT, itemAt, relicPose, linkAt, PANEL, panelAt, SEG, SLOT_START, slotPopAt,
  starBarAt, STAR_ROWS, STARS, starFill,
} from './layout';

const GUI_VERTEX = /* glsl */ `
varying vec2 p;
void main(){
  p=vec2(position.x,-position.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

// 星形、底板和偏到右下的浅色投影共用遮罩。左边先露出上下两个角，第五颗的小孔在第 76 帧出现。
// 星形按相邻台阶的覆盖率混合，保留尖角。半星亮面包括中间一列，分界落在该列的右沿。
const STARS_FRAGMENT = /* glsl */ `
varying vec2 p;
uniform float front, opening, tip, fade;
uniform float upper, notch, lastHole;
uniform float fills[5];
uniform vec3 rim, base, dim, lit;
const float rows[13] = float[13](${STAR_ROWS.map(w => w.toFixed(1)).join(',')});
const vec2 halfSize=vec2(${STARS.w / 2},${STARS.h / 2});
${revealFragment}
float edgeDistance(vec2 v){
  vec2 d=halfSize-abs(v);
  return min(d.x,d.y);
}
void main(){
  float dist=edgeDistance(p);
  float coverage=smoothstep(-.8,.8,dist)*revealAt(p);
  vec2 offset=p-vec2(${STARS.shadow.toFixed(1)});
  float shade=.14*fade*smoothstep(-2.,2.,edgeDistance(offset))*revealAt(offset);
  if(coverage+shade<=0.)discard;
  float edge=1.-smoothstep(-1.,1.,dist-${STARS.edge});
  vec3 color=mix(base,rim,edge);
  float alpha=.55*fade;
  float pitch=${STARS.pitch};
  float pixel=${STARS.size / STAR_ROWS.length};
  float local=p.x-(${STARS.inset});
  int i=int(clamp(floor(local/pitch+2.5),0.,4.));
  float x=local-(float(i)-2.)*pitch;
  float row=p.y/pixel+6.5;
  int mid=int(floor(row));
  float shape=0.;
  float blur=mix(3.5,1.25,fade);
  for(int j=-1;j<=1;j++){
    int k=mid+j;
    if(k<0 || k>=13)continue;
    float y=(row-float(k))*pixel;
    float band=smoothstep(-blur,blur,y)-smoothstep(-blur,blur,y-pixel);
    shape+=band*smoothstep(-blur,blur,.5*pixel*rows[k]-abs(x));
  }
  float bright=fills[i]>.5?1.:fills[i]>0.?1.-smoothstep(1.,2.,x):0.;
  float a=shape*mix(.46*pow(fade,.36),smoothstep(.05,.32,fade)*.12+.88,bright);
  float mixed=a+alpha*(1.-a);
  vec3 face=mix(dim,lit,bright)*a+color*alpha*(1.-a);
  float under=shade*(1.-coverage);
  alpha=mixed*coverage+under;
  gl_FragColor=vec4((face*coverage+base*under)/max(alpha,.0001),alpha);
  #include <colorspace_fragment>
}`;

// 九格的左上边压暗、右下边提亮。外围黑影有圆角，紧靠面板的黑边仍是阶梯角。
const PANEL_FRAGMENT = /* glsl */ `
varying vec2 p;
uniform vec2 halfSize;
uniform vec3 fade;
uniform float pitch, bevel, spread;
void main(){
  vec2 d=halfSize-abs(p);
  vec2 corner=max(vec2(0.),vec2(21.-spread)-d);
  float shadow=1.-smoothstep(17.,21.,length(corner));
  float gray=0.;
  float alpha=.68*shadow*fade.x;
  if(min(d.x,d.y)>=0. && max(d.x,d.y)>=8.){
    alpha=mix(fade.x,fade.z,smoothstep(0.,166.,p.y));
    gray=mix(215.,135.,clamp((p.y+166.)/336.,0.,1.));
    vec2 lo=p+halfSize,hi=halfSize-p;
    if(min(hi.x,hi.y)<bevel)gray=84.;
    if(min(lo.x,lo.y)<bevel && min(hi.x,hi.y)>=bevel)gray=255.;
    if(max(abs(p.x),abs(p.y))<1.5*pitch){
      vec2 cell=mod(p+1.5*pitch,pitch);
      gray=138.;
      if(min(cell.x,cell.y)<6.)gray=55.;
      else if(max(cell.x,cell.y)>pitch-6.)gray=255.;
    }
    if(gray>250.)alpha=fade.y;
  }else if(min(d.x,d.y)>=-6. && max(d.x,d.y)>=3.)alpha=fade.x;
  if(alpha<=0.)discard;
  float linear=gray==0.?0.:pow((gray/255.+.055)/1.055,2.4);
  gl_FragColor=vec4(vec3(linear),alpha);
  #include <colorspace_fragment>
}`;

const hexOf = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const gui = createGui(ctx, 1);
    // 横屏左右排（1920×1080 的版面），方屏和竖屏上下排（1080×1500 的版面）
    const wide = stage.width / stage.height > 1.3;
    const fit = num(params.scale, 1) * (wide ? Math.min(stage.width / 1920, stage.height / 1080) : Math.min(stage.width / 1080, stage.height / 1500));
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);
    // 上下排时各块的停留位置（参考单位）；左右排按参考片
    const L = wide ? { sub: 104 - 540, title: 204 - 540 } : { sub: -650, title: -555 };
    const itemShift = wide ? { x: 0, y: 0 } : { x: 322.5 - FRAME.dx, y: -170 - FRAME.dy - 96 };
    const rest = panelAt(200);
    const starShift = wide ? 0 : -starBarAt(100).x;
    const panelShift = wide ? { x: 0, y: 0 } : { x: -rest.x, y: 470 - rest.y };

    const sheet = keep(backdrop(ctx, fit, hexOf(params.backdrop, '#3E1607')));

    // ---- 物品（有厚度、带投影） ----
    const id = str(params.result, 'minecraft:golden_axe').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const gold = id === 'minecraft:golden_axe' && handle?.kind === 'item';
    const item = handle ? keep(trackedItem(ctx, handle, {
      spriteTilt: gold ? -45 : 0, mirror: gold, unit: (gold ? 528 : ITEM_HEIGHT * 16 / 15) * fit,
      thickness: 1, shadow: .4, shadowOffset: .02, restYaw: 24,
    })) : null;
    // 仅调本次展品材质。阴影、替换物品、槽位和共享贴图保持原色。
    if (gold) keep(materialCopies(THREE, ctx.scene, m => {
      if (!(m instanceof THREE.MeshBasicMaterial) || !m.map || m.color.r === 0) return;
      const before = m.onBeforeCompile.bind(m);
      const key = m.customProgramCacheKey();
      m.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>', `
          vec3 metal = gl_FragColor.rgb;
          float shine = smoothstep(.46, .93, metal.g);
          vec3 copper = vec3(metal.r*1.36, metal.g*.61, metal.b*.79);
          gl_FragColor.rgb = min(vec3(1.), copper + vec3(.19,.4,.48)*shine);
          #include <colorspace_fragment>`);
      };
      m.customProgramCacheKey = () => key + '|relic-gold';
    }));

    // ---- 展示框 ----
    const frameQuads = gui.quads(8, null, 5);

    // ---- 星条 ----
    const starUniforms = {
      phase: { value: 0 }, lowerEdge: { value: 0 },
      front: { value: 0 }, opening: { value: 0 }, tip: { value: 0 }, fade: { value: 0 },
      upper: { value: 0 }, notch: { value: 0 }, lastHole: { value: 0 },
      fills: { value: Array.from({ length: 5 }, (_, i) => starFill(num(params.stars, 3.5), i)) },
      rim: { value: new THREE.Color('#B9A49B') }, base: { value: new THREE.Color('#958479') },
      dim: { value: new THREE.Color('#E6DAD3') }, lit: { value: new THREE.Color('#F5F5F5') },
    };
    const stars = new THREE.Mesh(keep(new THREE.PlaneGeometry(STARS.w + 2 * STARS.shadow, STARS.h + 2 * STARS.shadow)), keep(new THREE.ShaderMaterial({
      uniforms: starUniforms, transparent: true, depthWrite: false,
      vertexShader: GUI_VERTEX, fragmentShader: STARS_FRAGMENT,
    })));
    gui.put(stars, 0, 0, 5);

    // ---- 九格面板 ----
    const panelRoot = new THREE.Group();
    gui.put(panelRoot, 0, 0);
    // 一个片元只混合一次。底板、格子和高光若逐层叠加，淡入时会提前变成实色。
    const panelFade = new THREE.Vector3();
    const panelSurface = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        halfSize: { value: new THREE.Vector2(PANEL.w / 2, PANEL.h / 2) },
        pitch: { value: PANEL.pitch }, bevel: { value: PANEL.bevel },
        spread: { value: PANEL.shadow }, fade: { value: panelFade },
      },
      vertexShader: GUI_VERTEX,
      fragmentShader: PANEL_FRAGMENT,
    }));
    const plate = keep(new THREE.PlaneGeometry(PANEL.w + 2 * PANEL.shadow, PANEL.h + 2 * PANEL.shadow));
    panelRoot.add(new THREE.Mesh(plate, panelSurface));
    const slotItems = await Promise.all(Array.from({ length: 9 }, async (_, i) => {
      const sid = str(params[`slot${i + 1}`], '').trim();
      const h = sid ? await ctx.resources.item(sid, { optional: true }) : null;
      if (!h) return null;
      const holder = new THREE.Group();
      const icon = h.single({ view: 'gui', glint: false });
      icon.scale.setScalar(PANEL.item);
      holder.add(icon);
      holder.position.set((i % 3 - 1) * PANEL.pitch, -(Math.floor(i / 3) - 1) * PANEL.pitch, 10);
      panelRoot.add(holder);
      return holder;
    }));

    // ---- 连线 ----
    const linkQuads = gui.quads(1, null, 2);

    const sub = keep(heading(ctx, str(params.subtitle, ''), fontOf(params.subtitleFont), true, '#FFFFFF'));
    const title = keep(heading(ctx, str(params.title, ''), fontOf(params.titleFont), false, hexOf(params.titleColor, '#FFC23A')));
    gui.put(sub.root, 0, L.sub, 20);
    gui.put(title.root, 0, L.title, 21);

    clock.cue(CUES.enter, 'moveSound', 'moveVolume');
    if (handle) clock.cue(CUES.item, 'sound', 'volume');
    if (title.root.children.length) clock.cue(CUES.title, 'popSound', 'popVolume');
    for (const f of CUES.slots) clock.cue(f, 'popSound', 'popVolume');
    clock.cue(CUES.exit, 'moveSound', 'moveVolume');

    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        gui.root.visible = visible;
        gui.root.scale.setScalar(fit);

        const p = itemAt(f);
        const ix = p.x + itemShift.x, iy = p.y + itemShift.y;
        const pose = gold ? relicPose(f) : { dx: 0, dy: 0, tilt: 0 };
        item?.update({ x: (ix + pose.dx) * fit, y: -(iy + pose.dy) * fit, scale: visible ? p.scale : 0, tilt: pose.tilt, width: 1 });

        // 展示框跟着物品
        const fx = ix + FRAME.dx, fy = iy + FRAME.dy;
        const fr = frameAt(f);
        const W = FRAME.w / 2, H = FRAME.h / 2, lw = FRAME.line, c = FRAME.corner;
        const q = frameQuads;
        q.rect(0, fx + W - 2 * W * fr.top, fy - H - lw / 2, 2 * W * fr.top, lw);
        q.rect(1, fx - W - lw / 2, fy - H, lw, 2 * H * fr.left);
        q.rect(2, fx + W - lw / 2, fy + H - 2 * H * fr.right, lw, 2 * H * fr.right);
        q.rect(3, fx - W, fy + H - lw / 2, 2 * W * fr.bottom, lw);
        for (let i = 0; i < 4; i++) {
          const cx = fx + (i % 2 ? W : -W), cy = fy + (i < 2 ? -H : H), s = c * fr.corners;
          q.rect(4 + i, cx - s / 2, cy - s / 2, s, s);
          q.color(4 + i, '#FFFFFF');
        }
        for (let i = 0; i < 4; i++) q.color(i, '#E2C4B2', .30);
        q.commit();

        // 星条
        const bar = starBarAt(f);
        const sy = fy + STARS.dy;
        stars.visible = bar.fade > 0;
        // 上下排时用星条自己的停稳点居中。
        const sx = bar.x + starShift;
        sheet.update(f, visible, fx, fy, sx, fr.corners, item ? p.scale : 0);
        stars.position.set(sx, -sy, 5);
        starUniforms.phase.value = f;
        starUniforms.lowerEdge.value = lowerEdgeAt(f);
        starUniforms.front.value = bar.front;
        starUniforms.opening.value = bar.opening;
        starUniforms.tip.value = bar.tip;
        starUniforms.upper.value = bar.upper;
        starUniforms.notch.value = bar.notch;
        starUniforms.lastHole.value = bar.lastHole;
        starUniforms.fade.value = bar.fade;

        // 面板
        const pn = panelAt(f, frame);
        const px = pn.x + panelShift.x, py = pn.y + panelShift.y;
        panelRoot.visible = pn.visible;
        panelRoot.position.set(px, -py, 0);
        panelFade.set(pn.opacity, pn.highlight, pn.bottom);
        slotItems.forEach((holder, i) => {
          if (!holder) return;
          const k = slotPopAt(f, frame, SLOT_START[i]!);
          holder.visible = k > 0;
          holder.scale.setScalar(k);
        });

        // 连线：横排从框右边到面板左边，竖排从星条下面到面板上边
        const link = linkAt(f);
        if (wide) {
          const x0 = fx + W + 4, x1 = px - PANEL.w / 2 - 4;
          linkQuads.rect(0, x0, fy + 6, Math.max(0, x1 - x0) * link, 10);
        } else {
          const y0 = sy + STARS.h / 2 + 6, y1 = py - PANEL.h / 2 - 6;
          linkQuads.rect(0, sx - 5, y0, 10, Math.max(0, y1 - y0) * link);
        }
        linkQuads.color(0, '#E3C3AF', .105);
        linkQuads.commit();

        sub.update(f);
        title.update(f);
      },
      dispose() {
        for (const o of own) o.dispose();
        frameQuads.dispose(); linkQuads.dispose();
      },
    };
  },
};
export default template;
