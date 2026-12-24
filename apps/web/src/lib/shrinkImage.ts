/**
 * Makes a picture small enough to send, in the browser, before any size limit is checked.
 * One rule for every upload that has a size limit: shrink first, refuse only what still
 * can't fit. Anything the browser can't redraw is kept as it is (the caller's checks decide).
 */

export interface ShrinkOptions {
  /** Longest side kept, in pixels. Never enlarges. */
  maxSide: number;
  /** A picture at or under this many bytes that already fits maxSide is kept as it is. */
  keepBelowBytes: number;
  /** The upload's limit: the result is made to fit under it when the browser can. */
  maxBytes?: number;
  /** Name used when the picture is redrawn (".jpg" is added). */
  fallbackName?: string;
}

/** Size that fits inside max × max, keeping the shape. Never enlarges. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** JPEG quality, then size, tried in turn until the picture fits maxBytes. */
export const SHRINK_STEPS: ReadonlyArray<{ quality: number; side: number }> = [
  { quality: 0.85, side: 1 },
  { quality: 0.7, side: 1 },
  { quality: 0.7, side: 0.75 },
  { quality: 0.6, side: 0.5 },
];

function encode(bitmap: ImageBitmap, width: number, height: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  // JPEG has no see-through parts: a white page under it keeps a PNG screenshot readable.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

export async function shrinkImageFile(file: File, options: ShrinkOptions): Promise<File> {
  if (!file.type.startsWith('image/') || typeof createImageBitmap !== 'function') return file;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const fitted = fitWithin(bitmap.width, bitmap.height, options.maxSide);
    if (fitted.width === bitmap.width && fitted.height === bitmap.height && file.size <= options.keepBelowBytes) return file;
    const base = file.name.replace(/\.[^.]+$/, '') || options.fallbackName || 'picture';
    let best: Blob | null = null;
    for (const step of SHRINK_STEPS) {
      const { width, height } = fitWithin(fitted.width, fitted.height, Math.max(fitted.width, fitted.height) * step.side);
      const blob = await encode(bitmap, width, height, step.quality);
      if (!blob) break;
      if (!best || blob.size < best.size) best = blob;
      if (options.maxBytes === undefined || blob.size <= options.maxBytes) break;
    }
    if (!best) return file;
    return new File([best], `${base}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    bitmap?.close?.();
  }
}
