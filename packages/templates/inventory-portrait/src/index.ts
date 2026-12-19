import type { TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { CUES, inspect, SEG } from './layout';
import { bloom, cavern, shadow, wipe } from './cavern';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const scene = showcase(ctx, SEG, 510,360);
    const { group, plane, fit, root } = scene;
    CUES.forEach((at,i)=>scene.cue(at,i?'sound2':'sound'));
    const distance = 1250;
    const w = stage.width/fit, h = stage.height/fit;
    const camera = ctx.createStageCamera({fov:360/Math.PI*Math.atan(h/(2*distance))});
    ctx.setCamera(camera);
    const size = {value:new THREE.Vector2(w,h)};
    const frame = {value:0}, zoom={value:0};
    const light = {value:new THREE.Color(str(params.light,'#AE006D'))};
    const cave = {value:0};
    const bg = plane(root,w*2,h*2,-distance,cavern,{size,frame,zoom,light,cave});
    bg.renderOrder=-200;
    const amount={value:0};
    const mask=plane(root,w*(1-580/distance),h*(1-580/distance),580,wipe,{size,amount},true);
    const skin = params.skin;
    const player = await ctx.resources.player(
      skin && typeof skin === 'object' && !Array.isArray(skin) && skin.source === 'user' && typeof skin.id === 'string'
        ? { source:'user',id:skin.id,model:skin.model==='slim'?'slim':'wide' }
        : skin && typeof skin === 'object' && !Array.isArray(skin) && skin.model === 'slim'
          ? {source:'default',model:'slim'}:null);
    const figure = group(0,0,-540);
    figure.add(player.object);
    const desk = group(0,0);
    const block = await ctx.resources.block(str(params.table,'minecraft:crafting_table'),{shading:true,optional:true});
    if(block){
      const table=block.single();
      table.position.set(0,-.5,-.5);
      table.rotation.y=Math.PI/2;
      desk.add(table);
    }
    const warmth=plane(root,1,1,12,`varying vec2 screen;void main(){vec2 v=screen-.5;gl_FragColor=vec4(.97,.27,.07,.17*exp(-dot(v,v)*6.));}`,{});
    warmth.visible=!!block;
    const shade=plane(desk,.56,.52,0,shadow,{});
    shade.visible=!!block;
    shade.position.set(0,.012,-.52);
    shade.renderOrder=8;
    shade.rotation.x=-Math.PI/2;
    const item = await ctx.resources.item(str(params.held,'minecraft:netherite_sword'),{optional:true});
    const blade=group(0,0,46);
    if(item){
      const model=item.single({view:'model',glint:bool(params.enchanted,true)});
      model.rotation.set(.28,-.16,Math.PI-.11);
      blade.add(model);
    }
    const aura=plane(blade,.94,.69, .28,bloom,{reach:{value:.98}});
    if(aura.material instanceof THREE.ShaderMaterial) aura.material.blending=THREE.AdditiveBlending;
    aura.visible=!!item;
    const magnification=num(params.zoom,1.8);
    return {
      duration:scene.duration,cutTime:null,
      update(t){
        const {visible,f:sample}=scene.sample(t);
        // 仅消除整帧换算误差，避免 f370 提前开启溶解遮罩。快门子帧仍连续插值。
        const nearest=Math.round(sample);
        const f=Math.abs(sample-nearest)<1e-9?nearest:sample;
        const p=inspect(f,magnification);
        root.visible=visible&&p.dissolve>0;
        frame.value=f;
        cave.value=p.cave;
        bg.visible=p.cave>0;
        mask.visible=p.dissolve<1;
        amount.value=p.dissolve;
        zoom.value=Math.pow(p.width/284,.67);
        const angle=.071;
        desk.rotation.x=angle;
        desk.scale.setScalar(p.width);
        const front=p.rear-180+p.width*(Math.sin(angle)+(p.rear-180)*Math.cos(angle)/distance);
        desk.position.set(-2,-front,0);
        warmth.scale.set(p.width*.97,118,1);
        warmth.position.set(-2,-front-29,12);
        const unit=11.7*Math.pow(p.width/284,.67)*(1+540/distance);
        figure.position.set(3,(176-p.top)*(1+540/distance)-32*unit,-540);
        player.object.scale.setScalar(unit*16/.9375);
        player.setPose({headPitch:11+4*Math.sin(.017*f),headYaw:1.8*Math.cos(f*.015),
          parts:{rightArm:{x:-p.arm*.91,z:11,y:7},leftArm:{x:-p.arm*.91,z:-11,y:-7}}});
        blade.scale.setScalar(p.blade*.895*(1-46/distance));
        blade.position.set(-2,(180-p.bottom+.366*p.blade)*(1-46/distance),46);
      },
      dispose:scene.dispose,
    };
  },
};
export default template;
