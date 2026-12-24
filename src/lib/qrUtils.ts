const MAX_QR_CACHE = 80;
const qrCache = new Map<string, string>();

export async function generateQrDataUrl(value: string, width = 360): Promise<string> {
  const key = `${width}:${value}`;
  const cached = qrCache.get(key);
  if (cached) return cached;

  const { default: QRCode } = await import('qrcode');
  const url = await QRCode.toDataURL(value, {
    width,
    margin: 1,
    color: { dark: '#0B1221', light: '#FFFFFF' },
    errorCorrectionLevel: 'M',
  });

  if (qrCache.size >= MAX_QR_CACHE) {
    const oldest = qrCache.keys().next().value;
    if (oldest !== undefined) qrCache.delete(oldest);
  }
  qrCache.set(key, url);
  return url;
}

export function clearQrCache(): void {
  qrCache.clear();
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
