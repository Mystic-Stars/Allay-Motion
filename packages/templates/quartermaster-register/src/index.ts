import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { board } from './board';
import { DEF } from './layout';
import { boardAt, contentAt } from './motion';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, THREE, params } = ctx;
    const [enter, hold, exit] = DEF.durations;
    const win = overlayWindows(stage.fps, num(params.inDuration, enter), num(params.hold, hold), num(params.outDuration, exit));
    const own: { dispose(): void }[] = [];
    const view = await board(ctx, own);
    const font = fontOf(params.font);
    const plane = new THREE.PlaneGeometry(169, 169);
    own.push(plane);
    const items: { i: number; holder: InstanceType<typeof THREE.Mesh>; saturation: { value: number } }[] = [];
    for (const [i, parent] of view.cells.entries()) {
      const id = str(params[`item${i + 1}`], DEF.defaults[i]!).trim();
      const tex = id ? await ctx.resources.texture(id, { optional: true }) : null;
      if (tex) {
        const saturation = { value: 1 };
        const mat = new THREE.ShaderMaterial({
          uniforms: { icon: { value: tex }, saturation },
          vertexShader: `varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `uniform sampler2D icon; uniform float saturation; varying vec2 v;
            void main(){vec4 c=texture2D(icon,v); if(c.a<.1) discard;
              float l=dot(c.rgb,vec3(.30,.59,.11));
              gl_FragColor=vec4(mix(vec3(l),c.rgb,saturation),c.a);
              #include <colorspace_fragment>
            }`,
          transparent: true, depthWrite: false,
        });
        own.push(mat);
        const holder = new THREE.Mesh(plane, mat);
        holder.position.set(0, 17, 2);
        parent.add(holder);
        items.push({ i, holder, saturation });
      }
      const tag = str(params[`tag${i + 1}`], '').trim();
      if (!tag) continue;
      const t = ctx.text.create({ text: tag, size: DEF.nametag!.px, color: '#FFEC76', font, align: 'center' });
      const fit = Math.min(1, 166 / Math.max(t.width, 1));
      const backgroundMaterial = new THREE.MeshBasicMaterial({ color: '#050305' });
      const background = new THREE.Mesh(plane, backgroundMaterial);
      own.push(backgroundMaterial);
      background.scale.set(Math.min(186, t.width * fit + 25) / 169, 31 / 169, 1);
      background.position.set(0, -67, 4);
      t.object.position.set(0, -67, 5);
      t.object.scale.setScalar(fit);
      parent.add(background, t.object);
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const p = boardAt(t, win, stage.fps);
        view.draw(p);
        if (!p.visible) return;

        for (const { i, holder, saturation } of items) {
          const size = contentAt(p.f, i);
          holder.visible = size > 0;
          holder.scale.setScalar(Math.max(size, 1e-5));
          saturation.value = p.saturation;
        }
      },
      dispose() {
        for (const o of own) o.dispose();
        ctx.scene.remove(view.root);
      },
    };
  },
};

export default template;
