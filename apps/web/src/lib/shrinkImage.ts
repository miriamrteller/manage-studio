/**
 * Makes a picture small enough to send, in the browser, before any size limit is checked.
 * One rule for every upload that has a size limit: shrink first, refuse only what still
 * can't fit. Anything the browser can't redraw is kept as it is (the caller's checks decide).
 */

export interface ShrinkOptions {
  /** Longest side kept, in pixels. Never enlarges. */
  maxSide?: number;
  /**
   * Shortest side kept, in pixels. Use this instead of maxSide for screenshots: a long
   * scrolling screenshot keeps its width (and so its text size) instead of being squeezed.
   */
  maxShortSide?: number;
  /** Most pixels kept in all (width × height). Phones can't draw much more than 16 million. */
  maxPixels?: number;
  /** A picture at or under this many bytes that already fits is kept as it is. */
  keepBelowBytes: number;
  /** The upload's limit: the result is made to fit under it when the browser can. */
  maxBytes?: number;
  /** Name used when the picture is redrawn (".jpg" is added). */
  fallbackName?: string;
}

function scaleBy(width: number, height: number, scale: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Size that fits inside max × max, keeping the shape. Never enlarges. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  return fitImage(width, height, { maxSide: max });
}

/** The size a picture is redrawn at under every limit in options. Never enlarges. */
export function fitImage(
  width: number,
  height: number,
  options: Pick<ShrinkOptions, 'maxSide' | 'maxShortSide' | 'maxPixels'>,
): { width: number; height: number } {
  let scale = 1;
  if (options.maxSide) scale = Math.min(scale, options.maxSide / Math.max(width, height));
  if (options.maxShortSide) scale = Math.min(scale, options.maxShortSide / Math.min(width, height));
  if (options.maxPixels) scale = Math.min(scale, Math.sqrt(options.maxPixels / (width * height)));
  return scaleBy(width, height, scale);
}

/** JPEG quality, then size, tried in turn until the picture fits maxBytes. */
export const SHRINK_STEPS: ReadonlyArray<{ quality: number; side: number }> = [
  { quality: 0.85, side: 1 },
  { quality: 0.7, side: 1 },
  { quality: 0.7, side: 0.8 },
  { quality: 0.6, side: 0.65 },
  { quality: 0.5, side: 0.5 },
];

type Picture = { width: number; height: number; source: CanvasImageSource; close: () => void };

/** The picture, opened by the browser. Falls back to an <img> where createImageBitmap refuses it. */
async function openPicture(file: File): Promise<Picture | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close?.() };
    } catch {
      // Try an <img> below: some browsers open more picture types that way.
    }
  }
  if (typeof Image === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('picture_not_opened'));
      img.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) return null;
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => undefined };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function encode(picture: Picture, width: number, height: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  // JPEG has no see-through parts: a white page under it keeps a PNG screenshot readable.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture.source, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

export async function shrinkImageFile(file: File, options: ShrinkOptions): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  let picture: Picture | null = null;
  try {
    picture = await openPicture(file);
    if (!picture) return file;
    const fitted = fitImage(picture.width, picture.height, options);
    if (fitted.width === picture.width && fitted.height === picture.height && file.size <= options.keepBelowBytes) return file;
    const base = file.name.replace(/\.[^.]+$/, '') || options.fallbackName || 'picture';
    let best: Blob | null = null;
    for (const step of SHRINK_STEPS) {
      const { width, height } = scaleBy(fitted.width, fitted.height, step.side);
      const blob = await encode(picture, width, height, step.quality);
      if (!blob) break;
      if (!best || blob.size < best.size) best = blob;
      if (options.maxBytes === undefined || blob.size <= options.maxBytes) break;
    }
    if (!best) return file;
    return new File([best], `${base}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    picture?.close();
  }
}
