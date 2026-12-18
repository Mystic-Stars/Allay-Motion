// C219 大厅状态幕。全部数据来自参数，界面只模拟一次点击。
import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, rgbOf, str } from '../../_lib/src/gui-kit';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { CUT, lobby, SEG, joiningGlyph, pointerPose, readoutPose } from './layout';
import { fragment, badgeFragment } from './backdrop';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = transitionClock(ctx, SEG, CUT);
    const dirt = await ctx.resources.texture(str(params.dirt,''), { optional: true });
    const k = Math.min(stage.width / 640, stage.height / 360);
    const h = stage.height / k, w = stage.width / k;
    const u = { uCover: { value: 0 }, uHole: { value: 0 }, uBars: { value: 0 }, uFull: { value: false },
      uTile: { value:51.25 }, uHeader: { value:false }, uUnit: { value:k }, uDirt: { value: !!dirt }, uTexture: { value: dirt }, uColor: { value: linearColor(ctx,params.back,'#190E06') } };
    const bg = shaderQuad(ctx, { fragment, uniforms: u, renderOrder: -600 });
    // 入场途中，卡片上缘在泥土标题栏后方。
    const header = shaderQuad(ctx, { fragment, uniforms: { ...u, uHeader: { value:true } }, renderOrder: 30 });
    // 最后统一挖去圆内的界面和文字，透明黑直接覆盖预乘缓冲。
    const hole = shaderQuad(ctx, {
      uniforms: { uHole: u.uHole, uUnit: u.uUnit }, renderOrder: 10000,
      fragment: `varying vec2 vPos;
        uniform float uHole, uUnit;
        void main() {
          if (length(vPos) >= uHole * uUnit) discard;
          gl_FragColor = vec4(0.);
        }`,
    });
    hole.material.blending = THREE.NoBlending;
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(k);
    const font = fontOf(params.font);
    const selected = rgbOf(params.selected, '#54FF4F');
    const group = () => { const g = new THREE.Object3D(); gui.root.add(g); return g; };
    const top = group(), buttons = group(), cursor = group();
    const layers: { dispose(): void }[] = [];
    function ink(parent: Object3D, capacity: number, depth: number) {
      const q = gui.quads(capacity, null, depth);
      layers.push(q);
      parent.add(q.object);
      let i = 0;
      return { rect(x: number, y: number, width: number, height: number, color: string) {
        q.rect(i,x,y,width,height); q.color(i++,color);
      }, q };
    }
    function label(parent: Object3D, text: string, x: number, y: number, px: number, width: number, color = '#FFFFFF', left = false) {
      const t = ctx.text.create({ text, size: px, color, font, align: left ? 'left' : 'center' });
      t.object.position.set(x,-y,2);
      t.object.scale.setScalar(Math.min(1,width / Math.max(t.width,1)));
      parent.add(t.object);
      return t;
    }
    label(top,str(params.title,''),0,31,2.08,520,'#FFFF52').object.renderOrder=31;
    const keys = ink(buttons,6,-5);
    for (const [index, x] of [-126,124].entries()) {
      keys.rect(x-114,-24,228,48,'#060505');
      keys.rect(x-111,-21,222,42,index ? '#4D4D4D' : '#272729');
      if (index) {
        keys.rect(x-111,-21,219,38,'#A4A4A4');
        keys.rect(x-108,-18,216,35,'#767676');
      }
      label(buttons,str(index ? params.right : params.left,''),x,-2,1.92,204);
    }
    keys.q.commit();
    const text = (key: string) => str(params[key],'');
    const badge = !params.useItem && text('badge') ? await ctx.resources.texture(text('badge'),{optional:true}) : null;
    const item = params.useItem ? await ctx.resources.item(text('item'),{optional:true}) : null;
    const glyphs = Array.from(new Intl.Segmenter('en',{granularity:'grapheme'}).segment(text('server')),g=>g.segment);
    function entry(ghost: boolean) {
      const card=group();
      const borders = ['#FFFFFF',selected].map(color => {
        const edge = ink(card,28,0);
        for(const side of [-1,1]) {
          edge.rect(-153,side*39.4-1.35,306,2.7,color);
          edge.rect(side*161-1.35,-32,2.7,64,color);
          for(const end of [-1,1]) for(let j=0;j<6;j++) {
            const angle=j*Math.PI/10;
            edge.rect(side*(153+8*Math.cos(angle))-1.5,end*(32+7.4*Math.sin(angle))-1.5,3,3,color);
          }
        }
        edge.q.commit();
        return edge.q;
      });
      const opacity={value:1};
      const frame=shaderQuad(ctx,{width:54,height:54,fragment:badgeFragment,uniforms:{
        uBadge:{value:badge},uHasBadge:{value:!!badge},uOpacity:opacity,
      }});
      frame.mesh.position.set(-120.5,-1.4,-3);
      card.add(frame.mesh); layers.push(frame);
      if(item && !ghost){
        const obj=item.single({view:'gui'});
        obj.scale.setScalar(40);obj.position.set(-120,-1,4);card.add(obj);
      }
      const rows = [label(card,text('line1'),-82,6,1.7,228,'#B5ACAA',true),label(card,text('line2'),-82,23,1.7,228,'#B5ACAA',true)];
      const letters=glyphs.map(segment=>label(card,segment,0,-17,2.1,32,rgbOf(params.accent,'#FE3DEE'),true));
      const width=letters.reduce((sum,t,i)=>sum+(glyphs[i]===' '?6:t.width),0);
      const fit=Math.min(1,(text('server')==='Arcade Events'?148:228)/Math.max(1,width));
      let pen=-81;
      for(const [i,t] of letters.entries()) {
        t.object.position.x=pen;
        pen+=(glyphs[i]===' '?6:t.width)*fit;
      }
      return (f:number,p:ReturnType<typeof lobby>)=>{
        card.visible=f>=45 && f<181 && (!ghost||p.echo>0);
        if(!card.visible)return;
        const alpha=ghost ? .48*p.echo:Math.min(1,(f-45)*.28+.17)*(1-.48*p.echo);
        const width=ghost?p.echoWidth:p.width;
        card.position.y=180-p.y;
        card.scale.set(width/324,(ghost?p.echoWidth/4:p.height)/81,1);
        opacity.value=alpha;
        borders.forEach((border,i)=>{
          const green=Math.max(0,Math.min(1,(f-99)/6));
          border.object.visible=i===0?green<1:green>0;
          border.setOpacity(alpha*(i===0?1-green:green));
        });
        rows.forEach(t=>{
          const progress=Math.min(1,Math.max(0,(f-48)/15));
          t.object.position.x=-82-32*(1-progress);
          t.setOpacity(alpha*progress*progress);
        });
        letters.forEach((t,i)=>{
          const show=Math.min(1,Math.max(0,(f-55-(i*7)%13)/4));
          t.object.scale.set(fit*show,show,1);
          t.setOpacity(alpha);
        });
      };
    }
    const mainEntry=entry(false), echoEntry=entry(true);
    // 光标沿尖端定位，外沿和白色内芯分开，斜杠脚与箭头共用一条缩放轨迹。
    const cursorInk = ink(cursor,64,20);
    for (let j=0;j<31;j++) {
      const left=j<23?0:8, right=j<20?j*.89+1:j<23?18:14;
      cursorInk.rect(left,j,right-left,1,'#090909');
      if(j>3 && j<29){
        const x=j<20?1.6:9.4;
        const end=j<20?right-2:12.4;
        if(end>x)cursorInk.rect(x,j,end-x,1,'#FFFFFF');
      }
    }
    cursorInk.q.commit(); cursor.rotation.z=.35;
    // 条目放大到 484 宽时下边在 y234，下栏从 y283 开始。
    const searching = label(gui.root,text('searching'),0,78,1.65,256,'#B5ACAA');
    const ready = label(gui.root,text('ready'),0,78,1.65,256,selected);
    const joining = Array.from(new Intl.Segmenter('en', {granularity:'grapheme'}).segment(text('joining')),
      ({segment}) => label(gui.root, segment, 0, -82, 1.85, 32, selected));
    const advance = joining.map(t=>Math.max(2,t.width));
    const total=advance.reduce((a,b)=>a+b,0);
    const fit=Math.min(1,340/Math.max(1,total));
    const digits = Array.from({ length: 4 }, () => Array.from('0123456789%').map(ch => label(gui.root,ch,0,99,2.65,30)));
    clock.cue(26,'openSound','openVolume'); clock.cue(56,'readySound','readyVolume'); clock.cue(CUT);
    clock.cue(158,'readySound','readyVolume'); clock.cue(184,'exitSound','exitVolume');
    const corner = Math.hypot(w*.524,h+124)+2;
    const reveal = Math.hypot(w,h)*.5+2;
    return {
      duration: clock.duration, cutTime: clock.cutTime,
      update(t) {
        const { f, full, visible } = clock.sample(t);
        const p = lobby(f);
        bg.mesh.visible = gui.root.visible = visible;
        header.mesh.visible=visible && f>=45 && f<52;
        u.uTile.value=p.tile;
        u.uCover.value=123+(p.cover-123)*(corner-123)/467;
        u.uFull.value=full; u.uHole.value=p.hole*reveal/370; u.uBars.value=p.bars;
        top.position.y=h/2+61*(1-p.bars); buttons.position.y=-h/2-42+77*p.bars;
        hole.mesh.visible=visible && !full && p.hole>0;
        top.visible=f>=21 && p.bars>0; buttons.visible=f>=21 && p.bars>0;
        mainEntry(f,p); echoEntry(f,p);
        const pointer=pointerPose(f);
        cursor.visible=f>=77 && pointer.alpha>0;
        cursor.position.set(pointer.x-320,180-pointer.y,20);
        cursor.scale.setScalar(pointer.size/31);
        cursorInk.q.setOpacity(pointer.alpha);
        searching.object.visible=p.status==='searching';
        ready.object.visible=p.status==='ready';
        const states=joining.map((_,i)=>joiningGlyph(f,i,joining.length));
        const rise=1+Math.max(0,f-159)*.005;
        const widths=states.map((g,i)=>advance[i]!*fit*g.scale*rise*Math.min(1,g.opacity*2));
        let pen=-widths.reduce((sum,w)=>sum+w,0)/2;
        joining.forEach((letter,i)=>{
          const glyph=states[i]!, width=widths[i]!;
          letter.object.visible=glyph.opacity>0 && p.hole<120;
          letter.object.position.set(pen+width/2,glyph.y,2);
          letter.object.scale.setScalar(fit*glyph.scale*rise);
          letter.setOpacity(glyph.opacity);
          pen+=width;
        });
        const readout=String(p.percent)+(f>=145?'%':'');
        const counter=readoutPose(f);
        digits.forEach((slot,i)=>slot.forEach((digit,j)=>{
          digit.object.visible=f>=137 && p.hole<142 && readout[i]==='0123456789%'[j];
          const drop=j===10?counter.percentY:0;
          const x=(i-(readout.length-1)/2)*16*counter.scale;
          digit.object.position.set(x-(readout.length===1?6:0),180-counter.y-drop,2);
          digit.object.scale.setScalar(counter.scale*(1-drop*.015));
          digit.setOpacity(1-drop*.025);
        }));
      },
      dispose() { bg.dispose(); header.dispose(); hole.dispose(); for (const q of layers) q.dispose(); },
    };
  },
};
export default template;
