import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, num } from '../../_lib/src/gui-kit';
import { nineGrid } from '../../_lib/src/nine-grid';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { cornerFlash, ingredient, resultAt, ringInset, SEG, usesHeart } from './layout';
import { panelAt } from './panel';

// 复用当前模型的几何和贴图透明通道。亮部沿模型对角线扫过，不会照亮格子底色。
function highlight(ctx: SetupContext, piece: Awaited<ReturnType<typeof recipePiece>>, sweep: boolean, dark = false) {
  const { THREE } = ctx;
  const opacity = { value: 0 }, center = { value: 0 }, spread = { value: 0.165 };
  const materials: { dispose(): void }[] = [];
  const copy = piece.holder.clone();
  copy.position.set(0, 0, 0.2);
  copy.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const source = Array.isArray(node.material) ? node.material : [node.material];
    const masks = source.map((mat) => {
      const map = mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshLambertMaterial ? mat.map : null;
      const shader = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: mat.side,
        uniforms: { opacity, center, spread, image: { value: map } },
        vertexShader: `varying vec2 tex; varying float along;
          void main(){tex=uv;along=(position.x+position.y)*0.7071;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform float opacity,center,spread;uniform sampler2D image;varying vec2 tex;varying float along;
          void main(){float a=opacity;
            ${map ? 'a*=texture2D(image,tex).a;' : ''}
            ${sweep ? 'a*=1.-smoothstep(min(0.01,spread*0.145),spread,abs(along-center));' : ''}
            gl_FragColor=vec4(${dark ? 'vec3(0.012)' : 'vec3(1.)'},a);
            #include <colorspace_fragment>
          }`,
      });
      materials.push(shader);
      return shader;
    });
    node.material = Array.isArray(node.material) ? masks : masks[0]!;
  });
  piece.holder.add(copy);
  return {
    draw(a: number, at = 0, width = 0.165) { copy.visible = a > 0; opacity.value = a; center.value = at; spread.value = width; },
    dispose() { for (const m of materials) m.dispose(); },
  };
}

// 图标的长轴在局部对角线上，只收窄默认物品的横截面，旋转和扫光仍沿原长轴。
function narrow(ctx: SetupContext, piece: Awaited<ReturnType<typeof recipePiece>>) {
  const outer = new ctx.THREE.Group(), inner = new ctx.THREE.Group();
  outer.rotation.z = Math.PI / 4;
  inner.rotation.z = -Math.PI / 4;
  outer.scale.y = 0.61;
  for (const child of [...piece.holder.children]) inner.add(child);
  outer.add(inner);
  piece.holder.add(outer);
}

function tridentFinish(ctx: SetupContext, holder: InstanceType<SetupContext['THREE']['Object3D']>) {
  const { THREE } = ctx;
  const materials: InstanceType<typeof THREE.ShaderMaterial>[] = [];
  holder.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const source = node.material;
    if (!(source instanceof THREE.MeshBasicMaterial) || !source.map || !node.geometry.getAttribute('color')) return;
    const coat = new THREE.ShaderMaterial({
      uniforms: { image: { value: source.map } },
      vertexColors: true, transparent: true, side: source.side,
      vertexShader: `
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          tex=uv;
          shade=color.rgb;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        uniform sampler2D image;
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          vec4 sampleColor=texture2D(image,tex);
          if(sampleColor.a<.1) discard;
          float level=dot(sampleColor.rgb,vec3(.2126,.7152,.0722));
          vec3 body=vec3(.024,.045,.041)+sampleColor.rgb*.68;
          vec3 silver=vec3(.085,.145,.125)+level*vec3(.105,.17,.145);
          gl_FragColor=vec4(shade*mix(body,silver,smoothstep(.18,.4,level)),sampleColor.a);
          #include <colorspace_fragment>
        }`,
    });
    node.material = coat;
    materials.push(coat);
  });
  return materials;
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const grid = nineGrid(ctx);
    const clock = recipeClock(ctx, SEG);
    const vertical = stage.height > stage.width;
    const keyCell = num(params.keyCell, 5);
    const slots = Array.from({ length: 9 }, (_, i) => ingredient(i, keyCell, vertical));
    const inputs = await Promise.all(slots.map((s, i) => recipePiece(ctx, grid.gui, s.param, s.x, s.y, 47, i + 1)));
    inputs.forEach((p) => p.pose(1, 1.08));
    const heartSlots = slots.filter((s, i) => usesHeart(i, s.key, params[s.param], bool(params.heartIcons, true)));
    const hearts: ReturnType<typeof grid.gui.quads>[] = [];
    if (heartSlots.length) {
      const prefix = 'minecraft:gui/sprites/hud/heart/';
      const container = await ctx.resources.texture(prefix + 'container_hardcore', { optional: true });
      const full = await ctx.resources.texture(prefix + 'hardcore_full', { optional: true });
      if (container && full) {
        // 只换图标，数量和关键材料标记保留原来的独立图层。缺任一张时沿用可替换的物品。
        for (const s of heartSlots) inputs[slots.indexOf(s)]!.holder.visible = false;
        for (const [i, texture] of [container, full].entries()) {
          const layer = grid.gui.quads(heartSlots.length, texture, 4 + i);
          heartSlots.forEach((s, j) => layer.rect(j, s.x - 21, s.y - 21, 42, 42));
          layer.commit();
          hearts.push(layer);
        }
      }
    }
    const flashes = [0, 2, 6, 8].map((i) => highlight(ctx, inputs[i]!, false));
    const line = grid.gui.quads(6, null, 72);
    if (bool(params.showKeyLine, false)) {
      const { rect } = recipeInk(line);
      const { x, y } = slots[keyCell - 1]!;
      const side = x < grid.positions[4]!.x ? -1 : 1;
      const end = grid.positions[4]!.x + 100 * side;
      const start = x + 25 * side;
      rect(Math.min(start, end), y - 1, Math.abs(end - start), 2, '#FFD959');
      rect(end - 1, y - 13, 2, 14, '#FFD959');
      for (const edge of [-26, 24]) {
        rect(x + edge, y - 26, 2, 52, '#FFD959');
        rect(x - 26, y + edge, 52, 2, '#FFD959');
      }
      line.commit();
    }
    const { x, y } = grid.positions[9]!;
    const before = await recipePiece(ctx, grid.gui, 'before', x, y, 69);
    const result = await recipePiece(ctx, grid.gui, 'result', x, y, 76);
    if (params.before === 'minecraft:trident') narrow(ctx, before);
    if (params.result === 'minecraft:trident') narrow(ctx, result);
    const shade = highlight(ctx, before, false, true);
    const shine = highlight(ctx, result, true);
    // 扫光已从原材质取得透明轮廓。仅给本次展示的原版三叉戟压低银白高光，保留绿色杆身。
    const finish = params.result === 'minecraft:trident' ? tridentFinish(ctx, result.holder) : [];
    const geometry = new THREE.PlaneGeometry(150, 150);
    const frame = { value: 0 }, inset = { value: 0 };
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { frame, inset },
      vertexShader: 'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 p;uniform float frame,inset;
        float arc(vec2 origin,float start,float speed,float delay,float slow,float base){
          float t=frame-start;
          if(t<0.)return 0.;
          // 以格心量半径，避免白点刚跨过整格时变成十字。
          vec2 q=(floor((p-origin)/2.)+.5)*2.;
          float outer=base+0.72*min(t,slow)+speed*max(t-slow,0.)-inset;
          float inner=max(0.,(t-delay)*speed*1.6);// 参考片 201：第一圈第 82 帧先冒出半径约 5 的白点（第 82、84、86 帧亮像素 63、114、176），以每帧 0.72 慢长 8 帧后再按 speed 扩开；
          // 起点提前半帧：第 82 帧的动态模糊子帧从 81.5 起，不提前的话一半子帧没有白点，首圈发灰
          return step(length(q),outer)*step(inner,length(q+vec2(6.,-6.)));
        }
        void main(){float a=max(arc(vec2(-24.,20.),81.5,1.4,10.,8.,4.45),arc(vec2(0.),89.5,2.13,9.5,0.,6.8));
          a=max(a,arc(vec2(25.,27.),92.,1.25,4.,0.,4.));
          gl_FragColor=vec4(1.,1.,1.,a*(1.-smoothstep(112.,117.,frame)));
          #include <colorspace_fragment>
        }`,
    });
    const rings = new THREE.Mesh(geometry, material);
    grid.gui.put(rings, x, y, -55);
    clock.cue(14, 'moveSound', 'moveVolume');
    clock.cue(52);
    clock.cue(92);
    clock.cue(241, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const s = clock.sample(t);
        grid.draw(panelAt(s.f), s.visible && s.frame >= 4 - 1e-6 && s.frame < 245 - 1e-6);
        const p = resultAt(s.f, s.frame);
        for (const flash of flashes) flash.draw(cornerFlash(s.f));
        before.pose(p.revealed ? 0 : 1);
        shade.draw(params.before === 'minecraft:trident' ? 0.94 : 0);
        result.pose(p.revealed ? p.scale : 0);
        result.holder.position.x = x + p.shift;
        result.holder.position.y = -y + p.lift;
        result.holder.rotation.z = p.angle;
        shine.draw(p.shine, p.sweep, p.spread);
        rings.position.y = -y + p.ringLift;
        rings.visible = p.rings;
        frame.value = s.f;
        inset.value = ringInset(s.f);
      },
      dispose() {
        grid.dispose(); line.dispose(); shade.dispose(); shine.dispose(); geometry.dispose(); material.dispose();
        for (const flash of flashes) flash.dispose();
        for (const layer of hearts) layer.dispose();
        for (const m of finish) m.dispose();
      },
    };
  },
};
export default template;
