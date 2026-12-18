// 评审回取时比较 Worker 的原始字节。半透明色经过画布预乘和反预乘可能有舍入差，
// 因此另算一份将非完全不透明像素清零的摘要。原始摘要保留所有通道。
export async function reviewDigest(pixels: Uint8Array) {
  const copy = new Uint8Array(pixels);
  const sha256 = async () => {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
    return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  };
  const rgba = await sha256();
  for (let i = 0; i < copy.length; i += 4) {
    if (copy[i + 3] !== 255) copy.fill(0, i, i + 4);
  }
  return { rgba, opaque: await sha256() };
}
