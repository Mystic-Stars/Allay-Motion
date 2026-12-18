import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { armorOf, armorTextureId, buildArmor } from '../../_lib/src/controls/armor';
import { deltaText, poseAt, SEG } from './layout';
import { ledgerLine } from './line';

const template: TemplateModule = {
  async setup(ctx) {
    const s = showcase(ctx, SEG, 456, 360);
    const { params } = ctx;
    const panel = s.group(8, 0);
    const width = { value: 0 };
    s.plane(panel, 474, 182, -128, `varying vec2 screen; uniform float width;
      void main(){
        vec2 p=(screen-.5)*vec2(474.,182.);
        vec2 d=abs(p+vec2(200.-width*.5,0.))-vec2(width*.5,53.3);
        float a=max(max(d.x,d.y),min(d.x,d.y)+5.5);
        float x=p.x+200.;
        float flare=exp(-pow(abs(x-108.)/38.,2.))*step(p.y,0.)+exp(-pow(abs(x-width+13.)/40.,2.))*step(0.,p.y);
        vec3 c=vec3(38.,5.,57.)+vec3(3.,2.,5.)*exp(-abs(p.y)/39.);
        c+=vec3(6.,1.,10.)*smoothstep(2.,42.,p.y)*smoothstep(10.,140.,p.x);
        if(a> -5.5)c=vec3(36.,2.,56.)+vec3(12.,4.,19.)*flare;
        else if(a> -8.)c=mix(vec3(48.,8.,p.y>0.?77.:72.),vec3(109.,20.,255.),min(1.,flare));
        float dist=length(max(d,vec2(0.)));
        float shade=.35*exp(-.061*dist-.0068*dist*dist);
        gl_FragColor=a>0.?vec4(0.,0.,0.,shade):vec4(pow((c/255.+.055)/1.055,vec3(2.4)),1.);
        #include <colorspace_fragment>
      }`, { width });
    const keyLight = new ctx.THREE.PointLight(0xffeed4, 4.3, 0, 0);
    keyLight.position.set(-360, 340, 265);
    const rim = new ctx.THREE.PointLight(0xff2424, 3.6, 0, 0);
    rim.position.set(165, 85, 30);
    s.root.add(keyLight, rim, new ctx.THREE.AmbientLight(0xffeefa, 1.72));
    const panels = await Promise.all(['old', 'new'].map(async (panelKey, i) => {
      const group = s.group(0, 0, 0, panel);
      const itemKey = i ? 'after' : 'item';
      const id = str(params[itemKey], '').trim();
      const armor = armorOf(id);
      const texture = armor ? await ctx.resources.texture(armorTextureId(armor.slot, armor.material), { optional: true }) : null;
      const handle = id && !armor ? await ctx.resources.item(id, { optional: true }) : null;
      const model = s.group(0, 0, 0, group);
      if (armor && texture) {
        const own: { dispose(): void }[] = [];
        const dye = armor.material === 'leather' ? '#A06540' : null;
        const shell = buildArmor(ctx, armor.slot, texture, dye, own);
        for (const resource of own) s.keep(resource);
        // buildArmor 原点在单件中央，单位是模型像素。f70 头盔宽约 132，f182 胸甲约 136。
        const head = armor.slot === 'head';
        shell.scale.setScalar(head ? 9.7 : armor.slot === 'legs' ? 5.3 : 7.1);
        shell.rotation.set(head ? .25 : .15, head ? -.44 : -.38, head ? .045 : .095);
        if (head) {
          shell.scale.y = 12.5;
          shell.position.y = -10;
        }
        // 沿用装备的原始透明格与亮暗纹理，只给两件默认展品分区调色。
        if (id === 'minecraft:golden_helmet' || id === 'minecraft:netherite_chestplate') {
          const mesh = shell.children[0];
          if (mesh instanceof ctx.THREE.Mesh && mesh.material instanceof ctx.THREE.MeshLambertMaterial) {
            const mat = mesh.material;
            mat.customProgramCacheKey = () => head ? 'ledger-red-gold' : 'ledger-steel';
            mat.onBeforeCompile = shader => {
              shader.vertexShader = 'varying vec3 localPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>',
                '#include <begin_vertex>\nlocalPoint=position;');
              shader.fragmentShader = 'varying vec3 localPoint;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
                #include <map_fragment>
                float v=dot(diffuseColor.rgb,vec3(.3,.55,.15));
                ${head ? `
                  vec3 lacquer=mix(vec3(.028,.022,.045),vec3(.77,.035,.04),v);
                  float gilt=smoothstep(.72,.93,v)+step(3.,localPoint.y)*.18;
                  diffuseColor.rgb=mix(lacquer,vec3(1.,.36,.027),min(1.,gilt));
                  if(localPoint.y< -1.6)diffuseColor.rgb=vec3(.016,.043,.058)*(.48+v);
                ` : `
                  float red=max(step(5.1,abs(localPoint.x)),1.-step(-3.,localPoint.y));
                  diffuseColor.rgb=v*mix(vec3(.91,1.16,1.86),vec3(2.45,.28,.76),red);
                `}
              `);
            };
          }
        }
        model.add(shell);
      } else if (handle) {
        const mesh = handle.single({ view: 'model', glint: i === 1 });
        mesh.scale.setScalar(151);
        model.add(mesh);
      } else if (id) {
        s.label(model, itemKey, 0, 0, 9, 112, '#F3E9CC', 'center', '?', 'font');
      }
      model.position.set(-156, 11, 0);
      const title = str(params[panelKey], '').trim();
      const limit = title === 'Samurai Helmet' ? 162 : title === 'Samurai Chestplate' ? 212
        : i && (params.showDelta || params.delta !== 3) ? 222 : 260;
      const lines = [title, ...str(params[panelKey + 'Note'], '').split('\n').slice(0, 3)]
        .map((text, j) => ledgerLine(ctx, s, group, text, j, j ? 272 : limit));
      const delta = num(params.delta, 3);
      if (i && (params.showDelta || delta !== 3)) s.label(group, 'delta', 187, -27, 1.9, 35, delta >= 0 ? '#89FFAA' : '#FF807B', 'right', deltaText(delta), 'font');
      return (p: ReturnType<typeof poseAt>, f: number) => {
        group.visible = Number(p.upgraded) === i;
        model.scale.setScalar(p.item);
        for (const draw of lines) draw(f, p.width);
      };
    }));
    s.cue(25, 'moveSound', 'moveVolume'); s.cue(133); s.cue(324, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f, frame, visible } = s.sample(t);
        // 只在帧中心选择物品和文案，避免快门跨越硬切时叠出两套文字。
        const p = poseAt(f, frame);
        width.value = p.width;
        s.root.visible = visible && p.width > 0 && p.scale > 0;
        panel.rotation.z = p.angle;
        panel.scale.setScalar(p.scale);
        panel.position.y = p.lift;
        panels.forEach(pose => pose(p, f));
      },
    };
  },
};
export default template;
