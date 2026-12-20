// WebP로 저장한다. WebP를 못 만드는 브라우저(일부 사파리)는 조용히 무압축에 가까운 PNG를 주므로 JPEG로 다시 만든다
export async function canvasToCompressedBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  const encode = (type: string) => new Promise<Blob | null>(res => canvas.toBlob(res, type, quality));
  const webp = await encode('image/webp');
  if (webp?.type === 'image/webp') return webp;

  // JPEG는 투명한 부분이 검게 되므로 흰 바탕을 뒤에 깐다
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  }
  return encode('image/jpeg');
}
