// Vite 的 ?inline 样式表导入：处理过（地址换成产物地址）的 CSS 文本（embedded-sans.ts 用）
declare module '*.css?inline' {
  const css: string;
  export default css;
}
