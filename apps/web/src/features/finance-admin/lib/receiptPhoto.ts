import { RECEIPT_READ_MEDIA_TYPES, type ReceiptReadMediaType } from '@shared/receiptReading';

/** Release id of receipt photos and the VAT on expenses (packages/shared/src/releases.ts). */
export const RECEIPT_PHOTO_RELEASE = 'receipt_photo';

/** Longest side of a receipt photo we keep and read: sharp enough to read, well under 5 MB. */
export const RECEIPT_PHOTO_MAX_SIDE = 2000;
const JPEG_QUALITY = 0.85;

export function isReadableReceipt(file: File): file is File & { type: ReceiptReadMediaType } {
  return (RECEIPT_READ_MEDIA_TYPES as readonly string[]).includes(file.type);
}

/** Size that fits inside max × max, keeping the shape. Never enlarges. */
export function fitWithin(width: number, height: number, max = RECEIPT_PHOTO_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * A phone photo made smaller (JPEG, longest side 2000px), so it fits the receipts folder and
 * costs little to read. PDFs, small images and anything the browser can't redraw are kept as they are.
 */
export async function prepareReceiptFile(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    if (width === bitmap.width && height === bitmap.height && file.size < 1_500_000) {
      bitmap.close?.();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob) return file;
    const base = file.name.replace(/\.[^.]+$/, '') || 'receipt';
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

/** The file's bytes as base64 (no data: prefix). */
export async function fileToBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
