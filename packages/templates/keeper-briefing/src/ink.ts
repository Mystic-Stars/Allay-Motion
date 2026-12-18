// 时间纹理的第一行就是画面顶行，顶点着色器已将 st.y 换成向下为正。
export const inkMask = `
varying vec2 st;
uniform float a,b,tip;
uniform sampler2D plume;
void main(){
  if(st.x<1.+b/640. && a>=11.5 && st.y*360.>=tip){
    if(a>=35.)discard;
    float at=texture(plume,st).r*25.5+10.;
    if(at<=a+.001)discard;
  }
  gl_FragColor=vec4(0.);
}`;
