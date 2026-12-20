import type { PlayerArmor, SetupContext, TemplateModule } from '@allay/template-sdk';
import { showcase } from '../../_lib/src/showcase';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { CUES, KEYS, letter, pose, SEG, SLOTS, wearable } from './layout';
import { column, cutout, header } from './panel';

const template: TemplateModule = {
  async setup(ctx){
    const { params,stage,THREE }=ctx;
    const scene=showcase(ctx,SEG,300,360);
    const {group,root,plane,fit}=scene;
    const layers=num(params.layers,4);
    if(layers) CUES.forEach((at,i)=>scene.cue(at,i?`sound${i+1}`:'sound'));
    const card=group(0,0);
    const frame={value:0},cut={value:0},bottom={value:0},width={value:0};
    const size={value:new THREE.Vector2(stage.width/fit,stage.height/fit)};
    scene.backdrop(cutout,{frame,cut,width,size},true);
    const banner=group(0,37.5,-88,card);
    const board=group(-2,175.5,-98,card);
    const titleSize={value:new THREE.Vector2(226,89)},backSize={value:new THREE.Vector2(204,235)};
    const title=plane(banner,1,1,0,header,{size:titleSize,low:{value:.64},checkSize:{value:13.5},ink:{value:new THREE.Color('#343434')}});
    const back=plane(board,1,1,0,header,{size:backSize,low:{value:.91},checkSize:{value:13.5},ink:{value:new THREE.Color(str(params.pink,'#F52AE3')).multiplyScalar(1.07)}});
    back.renderOrder=-99;
    title.renderOrder=-90;
    const panel=group(0,167,-50,card);
    plane(panel,114,238,0,column,{bottom}).renderOrder=-50;
    const armor:PlayerArmor={};
    const metal:PlayerArmor={};
    // 只在单独的装备实例上调光，材质副本复用资源栈贴图，不改皮肤和其他槽位。
    function finish(object: InstanceType<SetupContext['THREE']['Object3D']>, leather = false) {
      const dye = new THREE.Color(str(params.dye, '#CB48BA'));
      const copies = new Map<InstanceType<typeof THREE.Material>, InstanceType<typeof THREE.Material>>();
      function copy(source: InstanceType<typeof THREE.Material>) {
        const existing = copies.get(source);
        if (existing) return existing;
        const material = scene.keep(source.clone());
        if (material instanceof THREE.ShaderMaterial && source instanceof THREE.ShaderMaterial) {
          material.uniforms = source.uniforms;
        }
        const baseKey = source.customProgramCacheKey();
        material.customProgramCacheKey = () => baseKey + (leather ? '|leatherIcon' : '|darkMetal');
        material.onBeforeCompile = (shader, renderer) => {
          source.onBeforeCompile(shader, renderer);
          shader.uniforms.leatherDye = { value: dye };
          const light = leather
            ? 'gl_FragColor.rgb = leatherDye * min(1., gl_FragColor.r * 4.8);'
            : 'gl_FragColor.rgb *= vec3(.155,.112,.21) + .65 * smoothstep(.03,.16,gl_FragColor.r);';
          shader.fragmentShader = 'uniform vec3 leatherDye;\n' + shader.fragmentShader.replace(
            '#include <colorspace_fragment>', light + '\n#include <colorspace_fragment>');
        };
        copies.set(source, material);
        return material;
      }
      object.traverse(node => {
        if (node instanceof THREE.Mesh) node.material = Array.isArray(node.material) ? node.material.map(copy) : copy(node.material);
      });
    }
    const icons: InstanceType<typeof THREE.Group>[]=[];
    for(const [i,slot] of SLOTS.entries()){
      if(i>=layers)break;
      const id=str(params[KEYS[i]!],'').trim();
      const piece=wearable(id,slot,str(params.dye,'#CB48BA'));
      if(piece==='netherite')metal[slot]=piece;
      else if(piece)armor[slot]=piece;
      const icon=group(0,-65+i*42,26,panel);
      if(slot==='head'&&piece){
        // 第一格能看见盔顶和两侧，使用空头盔模型。其余三格为正对镜头的物品栏图标。
        const helmet=await ctx.resources.player(null,{hideBody:true,armor:{head:typeof piece==='string'?piece:{material:'leather',color:piece.color}},pose:{bodyYaw:44}});
        if(piece==='netherite')finish(helmet.object);
        helmet.object.scale.setScalar(46);
        helmet.object.position.y=-77.6;
        icon.rotation.x=.42;
        icon.add(helmet.object);
      }else{
        const item=id?await ctx.resources.item(id,{optional:true}):null;
        if(item){
          const mesh=item.single({view:'gui'});
          if(piece==='netherite')finish(mesh);
          if(typeof piece==='object'&&piece.material==='leather')finish(mesh,true);
          mesh.scale.setScalar(slot==='chest'?45:42);
          icon.add(mesh);
        }
      }
      icons.push(icon);
    }
    const skin=params.skin;
    const player=await ctx.resources.player(
      skin && typeof skin === 'object' && !Array.isArray(skin) && skin.source === 'user' && typeof skin.id === 'string'
        ? { source:'user',id:skin.id,model:skin.model==='slim'?'slim':'wide' }
        : skin && typeof skin === 'object' && !Array.isArray(skin) && skin.model === 'slim'
          ? {source:'default',model:'slim'}:null,{armor,pose:{bodyYaw:39}});
    const stand=group(-37,259.6,88,card);
    stand.rotation.x=.42;
    player.object.scale.setScalar(100);
    stand.add(player.object);
    if(Object.keys(metal).length){
      const shell=await ctx.resources.player(null,{hideBody:true,armor:metal,pose:{bodyYaw:39}});
      shell.object.scale.copy(player.object.scale);
      finish(shell.object);
      stand.add(shell.object);
    }
    // 背板和装备栏先画完，再在透明队列写遮罩，最后画穿戴模型。
    const reveal={value:320};
    const wipe=plane(root,stage.width/fit,stage.height/fit,350,`
      varying vec2 screen;uniform vec2 size;uniform float reveal;
      void main(){vec2 p=(screen-.5)*size+vec2(320,180);
        if(p.y>=reveal+5.*sin(p.x*.12)+5.*cos(p.x*.07))discard;
        gl_FragColor=vec4(0.);}`,{reveal,size},true);
    for(const material of Array.isArray(wipe.material)?wipe.material:[wipe.material])material.transparent=true;
    wipe.renderOrder=190;
    stand.traverse(node=>{
      node.renderOrder=200;
      if(node instanceof THREE.Mesh){
        for(const material of Array.isArray(node.material)?node.material:[node.material])material.transparent=true;
      }
    });
    const titles=['title','subtitle'].map((key,row)=>{
      const chars=Array.from(str(params[key],'').trim());
      const line=group(0,row?50.8:22.3,170,card);
      // 头几帧字脚还在装备栏上方，需排在栏底之后、人物遮罩之前。
      const glyphs=chars.map(text=>scene.keep(clipGlyph(ctx,{text,size:2,font:fontOf(params.font),top:'#FB63EB',bottom:str(params.ink,'#F760E7'),cells:2,thicken:2,thickenY:1,shadow:{color:'#070307',offset:1},edgeLight:.1})));
      const total=glyphs.reduce((sum,g)=>sum+g.width+2,0)-2;
      const factor=Math.min(1.55,(row?140:136)/Math.max(1,total));
      let x=-total*.5;
      const glyphData=glyphs.map(g=>{
        const cx=x+g.width/2;
        g.object.renderOrder=175;
        line.add(g.object); x+=g.width+2;
        return {g,cx};
      });
      return {line,glyphData,factor,row};
    });
    return {
      duration:scene.duration,cutTime:null,
      update(t){
        const s=scene.sample(t);
        // 按帧播放和回拖换算可能相差浮点尾数。只校正整数帧附近的误差，保留子帧插值。
        const raw = Math.max(0, Math.min(SEG.outEnd + 1, s.f));
        const nearest = Math.round(raw);
        const f = Math.abs(raw - nearest) < 1e-9 ? nearest : raw;
        const p=pose(f);
        root.visible=s.visible&&p.visible;
        frame.value=f; cut.value=p.cut; bottom.value=(p.bottom-p.top)/p.scale-167; width.value=p.width;
        reveal.value=p.reveal;
        wipe.visible=f>=77&&f<100;
        card.position.set(p.x+p.slide-320,180-p.top,0);
        card.scale.setScalar(p.scale);
        card.rotation.z=-p.angle;
        banner.position.y=-37.5-p.borderShift;
        titleSize.value.set(14+p.width/p.scale,89);
        title.scale.set(titleSize.value.x,89,1);
        back.visible=p.base>0;
        backSize.value.y=p.base+14;
        back.scale.set(204,p.base+14,1);
        panel.position.x=p.spread+p.slotShift;
        panel.visible=f>=12;
        stand.visible=f>=77;
        for(const [i,icon] of icons.entries()){
          const k=Math.min(1,Math.max(0,(f-[22,14,25,34][i]!)/[10,11,10,10][i]!));
          icon.visible=k>0;
          icon.scale.setScalar(k);
        }
        for(const {line,glyphData,factor,row} of titles){
          line.scale.setScalar(letter(f,0,row).scale);
          for(const [i,{g,cx}] of glyphData.entries()){
            const a=letter(f,i,row);
            g.object.position.set(cx*factor,-a.drop,0);
            g.setOpacity(a.opacity);
            g.object.scale.set(factor,1.17,1);
          }
        }
      },dispose:scene.dispose,
    };
  },
};
export default template;
