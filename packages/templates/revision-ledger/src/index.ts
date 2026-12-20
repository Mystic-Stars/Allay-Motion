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
        float flare=exp(-pow(abs(x-108.)/38.,2.))*step(p.y,0.)+exp(-pow(abs(x-387.)/40.,2.))*step(0.,p.y);
        float wash=exp(-pow(abs(x-141.)/76.,2.))*step(p.y,0.);
        vec3 c=vec3(38.,5.,57.)+vec3(3.,2.,5.)*exp(-abs(p.y)/39.);
        c+=vec3(6.,1.,10.)*smoothstep(2.,42.,p.y)*smoothstep(10.,140.,p.x);
        c+=vec3(1.,0.,1.5)+wash*vec3(8.,1.,13.);
        if(a> -5.5)c=vec3(39.,5.,60.)+vec3(7.,3.,13.)*flare+wash*vec3(7.,2.,11.);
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
        if (id === 'minecraft:netherite_chestplate') {
          shell.scale.set(7.08, 7.34, 7.1);
          shell.rotation.set(.13, -.405, -.042);
        }
        if (head) {
          shell.scale.y = 12.5;
          if (id === 'minecraft:golden_helmet') {
            shell.scale.set(10.45, 14.1, 8.6);
            shell.rotation.set(.105, -.323, .035);
          }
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
                  float light=smoothstep(-2.,2.5,localPoint.y);
                  vec3 lacquer=mix(vec3(.024,.016,.037),vec3(.55,.029,.035),v*(.36+.64*light));
                  float gilt=smoothstep(.78,.98,v)*smoothstep(1.,3.,localPoint.y);
                  diffuseColor.rgb=mix(lacquer,vec3(1.,.49,.042),gilt);
                  if(localPoint.y< -1.3)diffuseColor.rgb=vec3(.018,.048,.058)*(.42+v);
                ` : `
                  float red=max(step(5.1,abs(localPoint.x)),1.-step(-3.,localPoint.y));
                  vec3 steel=mix(vec3(.72,.81,1.4),vec3(1.28,1.56,2.15),smoothstep(.06,.26,v));
                  diffuseColor.rgb=v*mix(steel,vec3(2.75,.38,1.09),red)+vec3(.006,.002,.014);
                `}
              `);
            };
          }
        }
        // 局部软影随物件翻入、回缩；独立于下方信息框的直角投影。
        s.plane(model, 206, 196, -97, `varying vec2 screen;
          void main(){
            vec2 p=abs(screen-.5)*vec2(206.,196.);
            float d=length(max(p-vec2(41.,37.),vec2(0.)));
            gl_FragColor=vec4(0.012,0.001,0.015,.59*exp(-.00152*d*d));
          }`, {});
        model.add(shell);
      } else if (handle) {
        const mesh = handle.single({ view: 'model', glint: i === 1 });
        mesh.scale.setScalar(151);
        model.add(mesh);
      } else if (id) {
        s.label(model, itemKey, 0, 0, 9, 112, '#F3E9CC', 'center', '?', 'font');
      }
      model.position.x = -156;
      const title = str(params[panelKey], '').trim();
      const limit = title === 'Samurai Helmet' ? 164 : title === 'Samurai Chestplate' ? 214
        : i && (params.showDelta || params.delta !== 3) ? 222 : 260;
      const lines = [title, ...str(params[panelKey + 'Note'], '').split('\n').slice(0, 3)]
        .map((text, j) => ledgerLine(ctx, s, group, text, j, j ? 272 : limit));
      const delta = num(params.delta, 3);
      if (i && (params.showDelta || delta !== 3)) s.label(group, 'delta', 187, -27, 1.9, 35, delta >= 0 ? '#89FFAA' : '#FF807B', 'right', deltaText(delta), 'font');
      return (p: ReturnType<typeof poseAt>, f: number) => {
        group.visible = Number(p.upgraded) === i;
        model.visible = p.item > 0;
        model.scale.set(p.item, p.item * p.unfold, p.item);
        model.rotation.z = p.lean;
        model.position.y = -p.itemY;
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
        s.root.visible = visible && p.visible;
        panel.position.x = p.offset;
        panel.rotation.z = p.angle;
        panel.scale.setScalar(p.scale);
        panel.position.y = p.lift;
        panels.forEach(pose => pose(p, f));
      },
    };
  },
};
export default template;
