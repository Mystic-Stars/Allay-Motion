import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk } from '../../_lib/src/recipe-grid';
import { shadowIcon } from '../../_lib/src/shadow-icon';
import { BOARD, LIFT, liquidLayer, noticeLayout, noticeLine, offer, SEG, SHADOW_ALPHA, stateAt } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const deal = offer(bool(params.hasSecond, false), bool(params.soldOut, false));
    const fit = Math.min(stage.width / (stage.width > stage.height ? 960 : 651), stage.height / 540);
    const gui = createGui(ctx, 1);
    const keepers: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(v: T) => (keepers.push(v), v);
    const { width: w, height: h, edge: e } = BOARD;
    const l = -w / 2, t = -h / 2;

    // 票背的阴影沿四边平滑衰减，角部用两个方向的覆盖率相乘。
    const shade = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { strength: { value: SHADOW_ALPHA }, halfSize: { value: new THREE.Vector2(w / 2, h / 2) } },
      vertexShader: `varying vec2 p;
        void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 p;
        uniform vec2 halfSize;
        uniform float strength;
        void main(){
          vec2 d = max(abs(p) - halfSize, vec2(0.));
          vec2 a = exp(-0.027 * d - 0.00058 * d * d);
          gl_FragColor = vec4(0., 0., 0., strength * a.x * a.y);
        }`,
    }));
    gui.put(new THREE.Mesh(keep(new THREE.PlaneGeometry(w + 160, h + 160)), shade), 0, 0, -205);

    const stone = keep(gui.quads(6 + 56 * 17, null, -200));
    const { rect } = recipeInk(stone);
    rect(l, t, w, h, '#000000');
    rect(l + e, t + e, w - 2 * e, h - 2 * e, '#565656');
    rect(l + e, t + e, w - 3 * e, e, '#AAAAAA');
    rect(l + e, t + 2 * e, e, h - 5 * e, '#AAAAAA');
    rect(l + e, t + h - 3 * e, e, 2 * e, '#6F6F6F');
    rect(l + 2 * e, t + 2 * e, w - 4 * e, h - 5 * e, '#6F6F6F');
    // 明暗石斑与板面一起转动。下沿两行落在暗边内，保留压暗后的色差。
    const rng = ctx.random('ticket-stone');
    const dx = (w - 4 * e) / 56, dy = (h - 5 * e) / 15;
    for (let row = 0; row < 17; row++) {
      for (let col = 0; col < 56; col++) {
        const n = rng.next() * 2 - 1;
        if (Math.abs(n) < 0.49) continue;
        const y = t + 2 * e + row * dy;
        const hh = Math.abs(n) > 0.94 ? dy / 2 : dy;
        const grey = Math.round((row < 15 ? 111 : 86) + n * Math.abs(n) * 6);
        rect(l + 2 * e + col * dx, y, dx, Math.min(hh, h / 2 - e - y), '#' + grey.toString(16).repeat(3));
      }
    }
    stone.commit();

    const arrow = keep(gui.quads(9, null, -150));
    const step = 5.7;
    const draw = recipeInk(arrow).rect;
    draw(-62.75, -8.55, 80, 17.1, '#FFFFFF');
    for (let i = 0; i < 8; i++) {
      const height = (15 - 2 * i) * step;
      draw(17.25 + i * step, -height / 2, step, height, '#FFFFFF');
    }
    arrow.commit();
    gui.put(arrow.object, deal.arrowX, -2.9, -150);

    const blocked = new THREE.Group();
    gui.put(blocked, deal.arrowX, -2.9, -140);
    if (deal.sold) {
      const bar = keep(gui.quads(10, null, 0));
      const ink = recipeInk(bar).rect;
      ink(-44, -15, 88, 8, '#411618');
      ink(-44, -18, 88, 8, '#FF7265');
      for (let i = 0; i < 8; i++) ink(-24 + i * 5, 4 - i * 6, 13, 7, '#FF7265');
      bar.commit();
      blocked.add(bar.object);
      const text = noticeLine(str(params.notice, ''));
      if (text) {
        // maxWidth 会把英文按空格断行，第一行会压住斜杠。
        const label = ctx.text.create({ text, font: { ...fontOf(params.noticeFont), shadow: true }, size: 3, align: 'center', color: '#FFFFFF' });
        const { y, scale } = noticeLayout(label.width, label.height);
        label.object.scale.setScalar(scale);
        label.object.position.set(0, -y, 1);
        blocked.add(label.object);
      }
    }

    const make = async (key: string, mark: string, x: number, size: number, qty: number) => {
      const group = new THREE.Group();
      const icon = keep(await shadowIcon(ctx, key, mark, 1 / 16, 0.47));
      if (key === 'result') {
        const id = str(params.result, '').trim();
        const dye = new THREE.Color(rgbOf(params.potionColor, '#A41578'));
        icon.root.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          const material = node.material;
          if (!(material instanceof THREE.MeshBasicMaterial) || !material.map) return;
          const { r, g, b } = material.color;
          if (!liquidLayer(id, bool(params.tintPotion, true), r, g, b)) return;
          // 仍用该物品的几何、纹理和透明度，只重映射药液的明暗。玻璃层保持资源包原色。
          node.material = keep(new THREE.ShaderMaterial({
            uniforms: { sourceMap: { value: material.map }, dye: { value: dye } },
            transparent: true, depthWrite: material.depthWrite, side: material.side,
            vertexShader: `varying vec2 vUv;
              void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
            fragmentShader: `uniform sampler2D sourceMap;
              uniform vec3 dye;
              varying vec2 vUv;
              void main(){
                vec4 texel=texture2D(sourceMap,vUv);
                if(texel.a<.001) discard;
                float value=dot(texel.rgb,vec3(.2126,.7152,.0722));
                float row=floor(vUv.y*16.)+.5;
                float light=clamp(.88*smoothstep(1.5,8.5,8.5-row)+.18*(.4-value),0.,.88);
                gl_FragColor=vec4(mix(dye,vec3(.96,.94,.97),light),texel.a);
              }`,
          }));
        });
      }
      icon.root.scale.setScalar(size);
      group.add(icon.root);
      gui.put(group, x, -7.3, 0);
      if (qty > 1) {
        const label = ctx.text.create({ text: String(qty), font: { ...fontOf(params.qtyFont), shadow: true }, size: size / 42, align: 'right', color: '#FFFFFF', maxWidth: size / 2 });
        label.object.position.set(0.39 * size, -0.34 * size, size);
        label.object.traverse((o) => { o.renderOrder = 3; });
        group.add(label.object);
      }
      return group;
    };
    const costs: InstanceType<typeof THREE.Group>[] = [];
    for (const [i, cost] of deal.costs.entries()) costs.push(await make(cost.key, String(i + 1), cost.x, deal.size, i ? 1 : num(params.qty, 1)));
    const goods = await make('result', '3', deal.resultX, 130, num(params.resultQty, 1));
    clock.cue(LIFT, deal.sound, deal.volume);
    return {
      duration: clock.duration, cutTime: null,
      update(time) {
        const { f, frame, visible } = clock.sample(time);
        const s = stateAt(f, frame, deal.sold);
        const b = s.board;
        gui.root.visible = visible && b.scale > 0;
        gui.root.position.set((b.x - 480) * fit, (270 - b.y) * fit, 0);
        gui.root.rotation.z = -b.angle;
        gui.root.scale.setScalar(b.scale * fit);
        arrow.object.visible = !s.blocked;
        blocked.visible = s.blocked;
        for (const cost of costs) {
          cost.visible = s.price > 0;
          cost.scale.setScalar(s.price);
        }
        goods.visible = s.goods > 0;
        goods.position.y = 6 + s.lift;
        goods.scale.setScalar(s.goods);
      },
      dispose() { for (const v of keepers) v.dispose(); },
    };
  },
};
export default template;
