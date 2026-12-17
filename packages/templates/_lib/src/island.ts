import type { SetupContext } from '@allay/template-sdk';

// 海岛方块图，坐标按 640×360。先铺水深、岩层和植被，再按街区逐栋放屋顶、灯和田地。
// 每块地由各水平等高线的左右界描述。相邻行按格取整，避免用噪声决定海岸走向。
type Row = readonly [number, number, number];
const terrain: readonly { color: number; rows: readonly Row[] }[] = [
  { color: 0x333f78, rows: [[8,383,584],[83,354,584],[159,381,584],[223,462,584],[300,521,584]] },
  { color: 0x374654, rows: [[9,54,325],[24,54,319],[42,54,307],[57,54,283],[72,54,263],[92,54,247],[106,54,224],[119,54,219],[139,54,205],[158,54,184],[177,54,180],[190,54,173],[200,54,152],[212,54,128],[216,54,100]] },
  { color: 0x384754, rows: [[222,52,85],[243,52,124],[261,52,151],[282,52,161],[296,52,184],[318,52,204],[351,52,258]] },
  { color: 0x374654, rows: [[6,369,585],[26,372,585],[47,354,585],[66,325,585],[84,313,420],[99,309,392],[111,312,362]] },
  { color: 0x34444c, rows: [[53,440,580],[79,451,581],[87,486,532]] },
  { color: 0x384a5c, rows: [[201,452,472],[207,418,491],[227,402,510],[242,391,555],[253,401,581],[263,421,584],[273,434,584],[290,440,580],[310,449,582],[319,472,582],[350,456,581]] },
  { color: 0x5b493a, rows: [[6,54,308],[24,54,303],[40,54,283],[61,54,271],[89,54,236],[103,54,218],[129,54,201],[142,54,188],[157,54,165],[173,119,158]] },
  { color: 0x626168, rows: [[8,64,296],[27,62,286],[52,60,262],[79,58,199],[96,59,180],[111,60,120]] },
  { color: 0xa5b0c1, rows: [[12,63,163],[24,64,154],[30,64,149],[41,65,141],[47,65,134],[52,65,135],[57,65,136],[61,65,129],[66,65,122],[72,65,114],[76,65,112],[79,65,91],[85,65,86]] },
  { color: 0xf3f5fc, rows: [[13,71,88],[32,71,86],[37,71,110],[42,72,118],[48,79,123],[53,80,126],[56,94,98]] },
  { color: 0xedf1fa, rows: [[28,93,101],[33,92,95],[39,93,114],[44,82,113]] },
  { color: 0xedf1fa, rows: [[28,109,110],[35,101,121],[39,99,115]] },
  { color: 0xe7edf5, rows: [[31,140,147],[39,126,139],[44,122,131],[49,119,121]] },
  { color: 0xedf1fa, rows: [[51,111,127],[55,114,134],[60,120,128],[65,119,125],[69,114,118]] },
  { color: 0xedf1fa, rows: [[52,71,83],[59,71,87],[62,73,93],[66,72,102],[72,71,105],[76,72,80]] },
  { color: 0xe4e9f4, rows: [[54,98,104],[57,92,105],[62,86,98],[68,78,104],[73,95,103]] },
  { color: 0x475339, rows: [[244,57,71],[266,59,98],[295,58,134],[316,60,150],[337,57,172],[352,58,191]] },
  { color: 0x476950, rows: [[15,412,581],[34,410,579],[52,377,581],[65,358,414],[77,339,383],[91,322,368]] },
  { color: 0x77777e, rows: [[17,451,537],[31,440,516],[47,452,513],[56,462,487]] },
  { color: 0x405739, rows: [[23,532,585],[45,507,584],[58,513,583],[74,549,583],[82,565,579]] },
  { color: 0x6b5b4d, rows: [[204,464,469],[209,431,471],[219,428,484],[228,427,487],[240,421,492],[249,429,491],[257,441,519],[265,448,551],[279,474,584],[287,493,581],[302,500,584],[323,499,584],[340,489,584]] },
  { color: 0x828389, rows: [[217,428,431],[227,424,435],[238,421,442],[246,426,455],[252,429,451],[261,440,446]] },
  { color: 0x8d8c93, rows: [[258,565,582],[272,548,584],[281,522,584],[293,503,583],[301,504,582],[314,530,582],[333,541,585]] },
];
// 俯视树冠组，以树种、行距和侧影区别岩滩、林地与岛内果树。
const groves = [
  [85,127,17,32],[112,135,35,27],[152,126,33,30],[177,117,33,31],[132,161,25,12],
  [202,100,24,18],[215,66,19,26],[239,58,12,18],[209,31,22,8],[165,45,15,13],[275,34,22,7],
  [93,296,12,29],[125,319,34,11],[84,327,13,18],[411,46,26,12],[531,48,20,12],
  [557,33,12,10],[456,231,24,19],[472,256,19,13],[485,263,13,13],[501,273,17,7],[510,268,20,8],[515,323,9,11],[547,272,9,7],
] as const;
const roofs = [
  [317,188,14,14],[318,216,9,9],[312,167,11,5],[330,113,11,7],[369,134,16,8],[362,143,9,4],
  [266,139,6,10],[256,147,6,5],[261,155,5,5],[272,168,4,4],[269,195,4,3],[251,218,7,9],
  [269,243,13,7],[263,252,4,4],[321,262,3,4],[357,243,10,7],[370,200,8,7],[361,206,7,5],
  [388,218,4,4],[389,208,4,3],[337,174,6,3],
] as const;
const trees = [[324,98],[274,134],[297,150],[272,155],[330,146],[355,141],[359,163],[387,165],[310,136],[289,206],[337,211],[335,198],[372,189],[385,235],[344,238],[305,248],[266,227],[248,194],[260,169],[243,229],[288,254],[325,280]] as const;

export function island(ctx: SetupContext) {
  const width=522, height=335;
  const data=new Uint8Array(width*height*4);
  const set=(x:number,y:number,color:number,light=1)=>{
    const col=Math.floor(x)-59,row=Math.floor(y)-13;
    if(col<0||row<0||row>=height||col>=width)return;
    const i=((height-1-row)*width+col)*4;
    data[i]=Math.min(255,(color>>16)*light);
    data[i+1]=Math.min(255,((color>>8)&255)*light);
    data[i+2]=Math.min(255,(color&255)*light);
    data[i+3]=255;
  };
  // 大块坡向、小块碎石、单格明暗用不同频率，避免短周期的竖向条带。
  function grain(x: number, y: number) {
    let z = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
    z = Math.imul(z ^ (z >>> 16), 0x45d9f3b);
    return ((z ^ (z >>> 16)) & 65535) / 65536;
  }
  for (let y = 13; y < 348; y++) for (let x = 59; x < 581; x++) {
    set(x,y,0x28437b,.98 + .04 * grain(x >> 2, y >> 2));
  }
  for (const {color,rows} of terrain) for (let j=1; j<rows.length; j++) {
    const [y0,a,b]=rows[j-1]!, [y1,c,d]=rows[j]!;
    for (let y=y0;y<y1;y++) {
      const k=(y-y0)/(y1-y0);
      const left=Math.round(a+(c-a)*k+5*grain(a,y>>1)-2.5);
      const right=Math.round(b+(d-b)*k+5*grain(b,y>>1)-2.5);
      for (let x=left;x<right;x++) {
        const light=grain(x,y), block=grain(x>>1,y>>1), slope=grain(x>>3,y>>3);
        const water=color===0x333f78 || color===0x374654 || color===0x384754 || color===0x34444c || color===0x384a5c;
        if (water) {
          const reef=Math.min(Math.abs(Math.hypot(x-496,y-150)-12),Math.abs(Math.hypot(x-553,y-173)-17));
          const shoal=color===0x333f78&&(reef<3+block*2 || (x>400 && y<104 && light>.81) || (x>534 && block>.72));
          set(x,y,shoal?0x414d80:color,.95+.07*slope+.03*block);
        } else if (color>=0xa5b0c1) {
          const ice = color===0xa5b0c1;
          const shelf = grain((x-y)>>2, y>>1) * .45 + light * .25 + block * .3;
          const shade = ice ? (shelf>.75 ? 0xd7dfe9 : color) : (shelf>.7 ? 0xbfc9db : color);
          set(x,y,shade,.95+.08*light);
        } else {
          const cliff = color===0x626168 || color===0x828389 || color===0x8d8c93 || color===0x77777e;
          const dirt = cliff && ((x>146&&x<249&&y<90) || x>437) && slope+.42*block>1.01;
          const stone = cliff && grain((x-y)>>1,(x+y)>>1)>.64;
          set(x,y,dirt?0x694c3f:stone?0x55565d:color,.68+.36*block+.24*slope+.2*light);
        }
      }
    }
  }
  // 雪坡上露出深色石隙，右侧有一条较窄的纵向裂谷。
  for (const [cx,cy,w,h] of [[116,39,5,2],[106,56,2,4],[103,60,3,2],[106,69,1,3],[128,60,1,3]] as const) {
    for (let y=-h;y<h;y++) for(let x=-w;x<w;x++) {
      set(cx+x,cy+y,0x29382e,.76+grain(x,y)*.66);
    }
  }
  function crown(cx:number,cy:number,r:number,gold=false) {
    for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
      if(Math.abs(x)+Math.abs(y)>r*1.46||Math.abs(x)>r-1||Math.abs(y)>r-1)continue;
      set(cx+x+1,cy+y+2,0x362b22);
    }
    for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
      const tier=Math.max(Math.abs(x),Math.abs(y));
      const light=grain(x+cx,y+cy);
      if(Math.abs(x)+Math.abs(y)>r*1.4+light*1.8||tier===r&&light<.66)continue;
      const color=gold?0x92691f:tier>r*.7?0x27382a:tier>r*.3?0x2d4936:0x3c5c43;
      set(cx+x,cy+y,color,(.75+.26*light+.24*grain((x+cx)>>1,(y+cy)>>1))*(.97-.19*(x+y)/r));
    }
  }
  for(const [cx,cy,w,h]of groves){
    let row=0;
    for(let y=-h;y<=h;y+=9,row++)for(let x=-w+row%2*6;x<=w;x+=11){
      if((x/w)**2+(y/h)**2>1)continue;
      const v=grain(cx+x,cy+y);
      if(v>.24)crown(cx+x+Math.floor(6*(v-.5)),cy+y+Math.floor(8*(grain(x,y)-.5)),v>.55?7:5);
    }
  }
  for(const [x,y]of [[214,65],[225,74],[219,43],[171,29],[186,48],[116,297],[423,32],[544,61]] as const)crown(x,y,5,true);
  // 环城内有两条弯道，街区的草带沿道路伸入。东北和西南各开一块浅色土路。
  for(let y=69;y<=306;y++)for(let x=197;x<=436;x++){
    const dx=x-317,dy=y-188,d=Math.hypot(dx,dy),a=Math.atan2(dy,dx);
    const dot=grain(x,y),block=grain(x>>1,y>>1),slope=grain(x>>3,y>>3);
    if(d>114+5*grain(x>>3,y>>3)+2*dot)continue;
    const path=Math.abs(d-64)<2 || Math.abs(d-89)<1.7 || Math.abs(Math.sin(a*4+.42))*d<3;
    const verge=Math.sin(.074*x+.06*y)+Math.cos(.17*y-.06*x)+2.5*block+dot;
    const grass=d<97 && (verge>2.17 || (x>282&&x<298&&y>145&&y<172));
    const field=Math.abs(dx-32+(dy-32)*.53)<7.8 && Math.abs(dy-31)<14;
    const color=field ? dot<.14?0x514e2b:0xb7a451:path?0x724e29:grass?0x41624c:d<96&&slope>.35?0x775c43:0x604d30;
    set(x,y,color,.8+.19*block+.18*dot+.05*slope);
    if(dot>.993&&d<100)set(x,y,0xded84a);
  }
  // 两圈均为 60 盏，起点在正东，两圈没有半格错位。
  for(const [r,n]of [[110.6,60],[101.8,60]]as const)for(let i=0;i<n;i++){
    const angle=i*Math.PI*2/n;
    const x=Math.round(316.25+r*Math.cos(angle)),y=Math.round(187+r*Math.sin(angle));
    for(let u=-2;u<=2;u++)for(let v=-2;v<=2;v++){
      const d=Math.abs(u)+Math.abs(v);
      if(d<=2)set(x+u,y+v,d===2&&u*v?0x4b423b:d===0?0xe5daca:0xa5a3a3,1-.16*v);
    }
  }
  for(const [x,y]of trees)crown(x,y,6);
  // 中心大屋的两段侧廊与零散的灰石墩。
  for(const [cx,cy] of [[287,133],[320,104],[317,159],[340,160],[353,197],[340,211],[397,168],[286,205],[274,227],[297,244],[335,266],[380,238]] as const){
    for(let x=-4;x<=4;x++)for(let y=-4;y<=5;y++){
      if(Math.abs(x)+Math.abs(y)>7)continue;
      set(cx+x,cy+y,y>3?0x37342e:0x80828a,1-.05*(x+y)+.12*grain(x,y));
    }
  }
  for(let y=-5;y<=5;y++)for(let x=-23;x<=23;x++)set(317+x,188+y,Math.abs(y)%4===1?0x534b3d:0x88867d);
  for(const [cx,cy,w,h]of roofs){
    for(let y=-h-1;y<=h+1;y++)for(let x=-w-1;x<=w+1;x++){
      const dx=Math.abs(x),dy=Math.abs(y),e=Math.min(w-dx,h-dy);
      const beam=Math.abs(dx-dy)<1.3, light=grain(cx+x,cy+y);
      if(cx===317){
        const tone = y > dx ? .69 : x > dy ? .86 : y < -dx ? 1.15 : .96;
        const rim=dx>11&&dy>11;
        set(cx+x,cy+y,e<0?0x392d20:e===0||rim?0x806544:beam&&e>2?0x9c8a58:0xc8bf90,tone*(.92+.16*light));
      }else if(cx===318){
        if (dx+dy>13)continue;
        if (y>2 && dy<8 && dx<7) { set(cx+x,cy+y,0x6c6251); continue; }
        set(cx+x,cy+y,e<=0?0x453b2c:y>1?0x95865a:0xe9d99e,.91+.19*light);
      }else{
        const u=(x+w)%8,v=(y+h)%7;
        if (dx+dy>w+h-3 && (cx+cy)%2===1) continue;
        const ridge=(u===1&&v>0)||(u===7&&v<4)||v===0||(v===4&&u>=4);
        const roof=v<3?0xdbcda0:v<5?0xb7a87e:0x746946;
        set(cx+x,cy+y,e<0?0x463728:ridge?0x664f31:roof,.75+.39*light);
      }
    }
  }
  const texture=new ctx.THREE.DataTexture(data,width,height,ctx.THREE.RGBAFormat);
  texture.colorSpace=ctx.THREE.SRGBColorSpace;
  texture.needsUpdate=true;
  return texture;
}
