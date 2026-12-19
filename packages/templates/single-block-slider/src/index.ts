// C320 正面贴合的五格共用一条轨迹；实色底板位于方块最后方。
import type { TemplateModule } from '@allay/template-sdk';
import { num, rgbOf, str } from '../../_lib/src/gui-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { CELLS, CELL_SIZE, CUT, SEG, frontPosition, stair } from './layout';

// 只在真实模型已绘制的像素上校正光色。沿用预乘 alpha，不改变覆盖率或素材的取样坐标。
const FILL_LIGHT = `
  vec4 post(vec2 uv) {
    vec4 s = texture(sceneColor, uv);
    if (s.a == 0. || texture(sceneDepth, uv).r >= 1.) return s;
    vec3 albedo = s.rgb / s.a;
    vec3 lit = albedo * vec3(.91, 1.012, 1.294) + vec3(.031, .0092, .0043);
    return vec4(min(lit, vec3(1.)) * s.a, s.a);
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const {params,stage,THREE}=ctx;
    const clock=transitionClock(ctx,SEG,CUT);
    const blockId = str(params.block,'minecraft:dirt');
    const block=await ctx.resources.block(blockId,{optional:true,shading:false});
    const unit=CELL_SIZE*stage.height/360;
    const depth=num(params.depth,24)*stage.height/360;
    const root=new THREE.Group();
    ctx.scene.add(root);
    const plane=new THREE.PlaneGeometry(1,1);
    // 底幕不写深度，和泥土颜色完全相同也不会被补光。
    const back=new THREE.MeshBasicMaterial({color:new THREE.Color(rgbOf(params.backdropColor,'#79553C')),depthWrite:false});
    const face=new THREE.MeshBasicMaterial({color:new THREE.Color('#9A704C')});
    const curtain=new THREE.Mesh(plane,back);
    curtain.position.z=-depth-1;
    curtain.scale.set(stage.width+6,stage.height+6,1);
    root.add(curtain);
    curtain.visible = params.solidBackdrop === true;
    if (block && blockId === 'minecraft:dirt' && params.dirtLighting !== false) {
      ctx.post(FILL_LIGHT);
    }
    const sign=params.direction==='right' ? -1 : 1;
    const group=new THREE.Group();
    root.add(group);
    for(const [x,y] of CELLS){
      const obj=block?.single() ?? new THREE.Mesh(plane,face);
      obj.scale.set(unit,unit,depth);
      obj.position.set(sign*x*unit,y*unit,0);
      group.add(obj);
    }
    clock.cue(43);
    return {
      duration:clock.duration,cutTime:clock.cutTime,
      update(t){
        const { f, visible, full } = clock.sample(t);
        const p=stair(f);
        root.visible=visible;
        group.position.x=sign*frontPosition(p.front,stage.width,unit);
        curtain.position.x=full ? 0 : sign*p.wipe*(stage.width+6);
      },
      dispose(){plane.dispose();back.dispose();face.dispose();},
    };
  },
};
export default template;
