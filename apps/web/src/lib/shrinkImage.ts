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
  /** Most pixels kept in all (width × height). Never more than MAX_DRAW_PIXELS. */
  maxPixels?: number;
  /** A picture at or under this many bytes that already fits is kept as it is. */
  keepBelowBytes: number;
  /** The upload's limit: the result is made to fit under it when the browser can. */
  maxBytes?: number;
  /** Name used when the picture is redrawn (the new extension is added). */
  fallbackName?: string;
  /**
   * What the picture is redrawn as. "same" keeps a PNG or WebP as it is (sharp edges and
   * see-through parts, for logos); anything else becomes JPEG. Default: JPEG.
   */
  output?: 'image/jpeg' | 'image/webp' | 'same';
}

/**
 * Most pixels redrawn in all (width × height), whatever the caller asks: a phone browser can't
 * draw a canvas much bigger than 16 million pixels. A long scrolling screenshot that passes it
 * is made narrower only as much as needed.
 */
export const MAX_DRAW_PIXELS = 16_000_000;

/** Vector pictures are never redrawn: that would make a sharp logo blurry. */
const NEVER_REDRAWN = ['image/svg+xml'];
/** Smallest longest side the size steps go down to. */
const MIN_SIDE = 256;
const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function outputType(file: File, output: ShrinkOptions['output']): string {
  if (output === 'same') return file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  return output ?? 'image/jpeg';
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
  const maxPixels = Math.min(options.maxPixels ?? MAX_DRAW_PIXELS, MAX_DRAW_PIXELS);
  scale = Math.min(scale, Math.sqrt(maxPixels / (width * height)));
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
  const img = new Image();
  // decode() settles once the picture is open, or fails; where it is missing, give up here.
  if (typeof img.decode !== 'function') return null;
  const url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) return null;
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => undefined };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function encode(picture: Picture, width: number, height: number, quality: number, type: string): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  if (type === 'image/jpeg') {
    // JPEG has no see-through parts: a white page under it keeps a PNG screenshot readable.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture.source, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function shrinkImageFile(file: File, options: ShrinkOptions): Promise<File> {
  if (!file.type.startsWith('image/') || NEVER_REDRAWN.includes(file.type)) return file;
  let picture: Picture | null = null;
  try {
    picture = await openPicture(file);
    if (!picture) return file;
    const fitted = fitImage(picture.width, picture.height, options);
    if (fitted.width === picture.width && fitted.height === picture.height && file.size <= options.keepBelowBytes) return file;
    const type = outputType(file, options.output);
    const fits = (blob: Blob) => options.maxBytes === undefined || blob.size <= options.maxBytes;
    let best: Blob | null = null;
    const tryStep = async (quality: number, side: number): Promise<boolean> => {
      const { width, height } = scaleBy(fitted.width, fitted.height, side);
      const blob = await encode(picture as Picture, width, height, quality, type);
      if (!blob) return true;
      if (!best || blob.size < best.size) best = blob;
      return fits(blob);
    };
    let side = 1;
    let done = false;
    for (const step of SHRINK_STEPS) {
      side = step.side;
      if ((done = await tryStep(step.quality, side))) break;
    }
    // Still too big (a huge PNG kept as PNG, which has no quality to lower): smaller again.
    while (!done && Math.max(fitted.width, fitted.height) * side * 0.7 >= MIN_SIDE) {
      side *= 0.7;
      done = await tryStep(0.5, side);
    }
    const result = best as Blob | null;
    if (!result) return file;
    // A browser that can't write the asked type writes PNG: name the file after what it got.
    const ext = EXTENSION[result.type] ?? 'jpg';
    const base = file.name.replace(/\.[^.]+$/, '') || options.fallbackName || 'picture';
    return new File([result], `${base}.${ext}`, { type: result.type || type });
  } catch {
    return file;
  } finally {
    picture?.close();
  }
}
