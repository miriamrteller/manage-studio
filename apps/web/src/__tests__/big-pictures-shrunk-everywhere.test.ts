// @vitest-environment jsdom
/**
 * Same mistake as MANAGE-STUDIO-M, fixed everywhere it was found (24 Dec 2026): class covers,
 * studio logos, lead form pictures and "Report a problem" screenshots refused a big picture
 * instead of making it smaller. Logos and form pictures keep their type, so they stay sharp
 * and see-through. Run: pnpm -C apps/web test big-pictures-shrunk-everywhere
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

let picture = { width: 4000, height: 4000 };
let bytesPerPixel = 0.5;
const drawn: Array<{ width: number; height: number; type: string; filled: boolean }> = [];
let filled = false;

function bigFile(bytes: number, type: string, name: string): File {
  const file = new File([new Uint8Array(16)], name, { type });
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
}

beforeEach(() => {
  drawn.length = 0;
  picture = { width: 4000, height: 4000 };
  bytesPerPixel = 0.5;
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ ...picture, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    filled = false;
    return { fillRect: () => (filled = true), drawImage: vi.fn(), fillStyle: '' } as unknown as CanvasRenderingContext2D;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb, type) {
    drawn.push({ width: this.width, height: this.height, type: type as string, filled });
    const blob = new Blob([new Uint8Array(8)], { type: type as string });
    Object.defineProperty(blob, 'size', { value: Math.round(this.width * this.height * bytesPerPixel) });
    cb(blob);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('big pictures are made smaller, never refused for their size', () => {
  it('studio logo: a big PNG stays a see-through PNG and fits 2 MB', async () => {
    const { prepareLogoFile, MAX_LOGO_BYTES } = await import('@/lib/tenantLogoUpload');
    const out = await prepareLogoFile(bigFile(8_000_000, 'image/png', 'logo.png'));
    expect(out.type).toBe('image/png');
    expect(out.name).toBe('logo.png');
    expect(out.size).toBeLessThanOrEqual(MAX_LOGO_BYTES);
    expect(drawn.every((d) => !d.filled)).toBe(true);
  });

  it('studio logo: one under 2 MB, or an SVG, is kept exactly as it is', async () => {
    const { prepareLogoFile } = await import('@/lib/tenantLogoUpload');
    const small = bigFile(900_000, 'image/png', 'logo.png');
    const svg = bigFile(3_000_000, 'image/svg+xml', 'logo.svg');
    expect(await prepareLogoFile(small)).toBe(small);
    expect(await prepareLogoFile(svg)).toBe(svg);
    expect(drawn).toHaveLength(0);
  });

  it('class cover: a big phone photo becomes a 1200px WebP', async () => {
    picture = { width: 8064, height: 6048 }; // 48 MP phone photo
    const { prepareCoverImageBlob } = await import('@/features/classes/lib/offeringImageStorage');
    const out = await prepareCoverImageBlob(bigFile(12_000_000, 'image/jpeg', 'IMG.jpg'));
    expect(out.type).toBe('image/webp');
    expect(Math.max(drawn[0].width, drawn[0].height)).toBe(1200);
  });

  it('class cover: something the browser cannot open is still refused as "not a picture"', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => Promise.reject(new Error('no'))));
    vi.stubGlobal('Image', undefined);
    const { prepareCoverImageBlob } = await import('@/features/classes/lib/offeringImageStorage');
    await expect(prepareCoverImageBlob(bigFile(100, 'text/plain', 'a.txt'))).rejects.toThrow('errors.image_invalid_type');
  });

  it('lead form picture: a big WebP stays WebP and fits 2 MB', async () => {
    const { prepareFormImage, FORM_IMAGE_MAX_BYTES } = await import('@/features/crm/services/leadFormsService');
    const out = await prepareFormImage(bigFile(6_000_000, 'image/webp', 'banner.webp'));
    expect(out.type).toBe('image/webp');
    expect(out.size).toBeLessThanOrEqual(FORM_IMAGE_MAX_BYTES);
  });

  it('Report a problem: a 5K screen screenshot fits 5 MB and passes the check', async () => {
    picture = { width: 5120, height: 2880 };
    const { prepareProblemScreenshot, SCREENSHOT_MAX_BYTES } = await import('@/lib/monitoring');
    const out = await prepareProblemScreenshot(bigFile(19_000_000, 'image/png', 'screen.png'));
    expect(out.type).toBe('image/jpeg');
    expect(out.size).toBeLessThanOrEqual(SCREENSHOT_MAX_BYTES);
  });
});
