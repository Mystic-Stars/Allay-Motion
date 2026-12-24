/** 去掉文字里的本机路径，文件名也不留。写日志、交给外部客户端之前用 */
export function withoutPaths(text: string): string {
  return text
    .replace(/(["'`])(?:file:\/\/|[a-z]:[\\/]|\\\\)[^"'`\n]*\1/gi, '$1…$1')
    .replace(/(?:file:\/\/|(?<![a-z])[a-z]:[\\/]|\\\\)[^\n"'`<>|)]*/gi, '…')
    .replace(/(?<![\w./:-])\/(?:home|Users|tmp|var|private)\/[^\n"'`)]*/g, '…');
}
