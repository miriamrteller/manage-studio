// @vitest-environment jsdom
/**
 * Bug MANAGE-STUDIO-M (24 Dec 2026): a client's payment screenshot over 5 MB was refused with
 * "proof_too_big" on the photo order payment page. Root cause: the picture was sent exactly as
 * picked, so the 5 MB limit refused it instead of the picture being made to fit. Owner: "if a
 * screenshot is too big just shrink it". Every payment screenshot upload (photo orders, pay links,
 * enrolment) now shrinks the picture in the browser first. Keep this test.
 * Run: pnpm -C apps/web test payment-screenshot-too-big
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROOF_MAX_BYTES, PROOF_MAX_PIXELS, PROOF_MAX_SHORT_SIDE } from '@shared/paymentMethods';
import { fitImage } from '@/lib/shrinkImage';

const invoke = vi.fn(async (_name: string, _opts: unknown) => ({ data: { ok: true }, error: null }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }));

/** A picture of the given pixel size; the "browser" makes JPEGs of bytesPerPixel × pixels. */
let picture = { width: 1290, height: 2796 };
let bytesPerPixel = 0.3;
const drawn: Array<{ width: number; height: number; quality: number }> = [];

function bigFile(bytes: number, type = 'image/png', name = 'screenshot.png'): File {
  const file = new File([new Uint8Array(16)], name, { type });
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
}

beforeEach(() => {
  drawn.length = 0;
  picture = { width: 1290, height: 2796 };
  bytesPerPixel = 0.3;
  invoke.mockClear();
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ ...picture, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    fillStyle: '',
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb, _type, quality) {
    drawn.push({ width: this.width, height: this.height, quality: quality as number });
    const size = Math.round(this.width * this.height * bytesPerPixel * ((quality as number) / 0.85));
    const blob = new Blob([new Uint8Array(8)], { type: 'image/jpeg' });
    Object.defineProperty(blob, 'size', { value: size });
    cb(blob);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MANAGE-STUDIO-M: a big payment screenshot is shrunk and sent, never refused', () => {
  it('shrinks a screenshot over 5 MB to a JPEG under the limit', async () => {
    const { preparePaymentScreenshot } = await import('@/lib/paymentScreenshot');
    const out = await preparePaymentScreenshot(bigFile(PROOF_MAX_BYTES + 2_000_000));
    expect(out.type).toBe('image/jpeg');
    expect(out.size).toBeLessThanOrEqual(PROOF_MAX_BYTES);
    expect(out.name).toBe('screenshot.jpg');
  });

  it('keeps it sharp: a big computer screenshot comes down to the readable size, never smaller first', async () => {
    picture = { width: 5120, height: 2880 };
    const { preparePaymentScreenshot } = await import('@/lib/paymentScreenshot');
    await preparePaymentScreenshot(bigFile(19_000_000));
    expect(Math.min(drawn[0].width, drawn[0].height)).toBe(PROOF_MAX_SHORT_SIDE);
  });

  // Largest realistic screenshots (owner, 24 Dec: "accept whatever the highest screenshot is").
  // Text is still readable at these sizes (checked in a real browser: 15px or more).
  const opts = { maxShortSide: PROOF_MAX_SHORT_SIDE, maxPixels: PROOF_MAX_PIXELS };
  it.each([
    ['phone screenshot', 1320, 2868, 1320],
    ['long scrolling phone screenshot', 1290, 12000, 1290],
    ['very long scrolling screenshot', 1290, 30000, 829],
    ['4K computer screen', 3840, 2160, 2844],
    ['5K computer screen', 5120, 2880, 2844],
    ['6K computer screen', 6016, 3384, 2844],
  ])('%s (%ix%i) keeps a readable width', (_name, w, h, width) => {
    const out = fitImage(w, h, opts);
    expect(out.width).toBe(width);
    expect(out.width * out.height).toBeLessThanOrEqual(PROOF_MAX_PIXELS + w + h);
  });

  it('a long scrolling screenshot is never squeezed by its length alone', () => {
    expect(fitImage(1290, 10000, opts)).toEqual({ width: 1290, height: 10000 });
  });

  it('tries lower quality, then a smaller size, until it fits', async () => {
    picture = { width: 2560, height: 2560 };
    bytesPerPixel = 2.5; // ~6.4 MB at 1600px and full quality
    const { preparePaymentScreenshot } = await import('@/lib/paymentScreenshot');
    const out = await preparePaymentScreenshot(bigFile(12_000_000));
    expect(drawn.length).toBeGreaterThan(1);
    expect(out.size).toBeLessThanOrEqual(PROOF_MAX_BYTES);
  });

  it('sends a small screenshot as it is', async () => {
    picture = { width: 1170, height: 2532 };
    const { preparePaymentScreenshot } = await import('@/lib/paymentScreenshot');
    const file = bigFile(400_000);
    expect(await preparePaymentScreenshot(file)).toBe(file);
    expect(drawn).toHaveLength(0);
  });

  it('turns a picture type we do not keep (e.g. a phone photo) into a JPEG', async () => {
    const { preparePaymentScreenshot } = await import('@/lib/paymentScreenshot');
    const out = await preparePaymentScreenshot(bigFile(3_000_000, 'image/heic', 'IMG_1.HEIC'));
    expect(out.type).toBe('image/jpeg');
  });

  it('photo order payment page: a 7 MB screenshot reaches the server', async () => {
    const { ClientPhotoShopService } = await import('@/features/jobs/services/clientPhotoShopService');
    await ClientPhotoShopService.sendProof({ engagementId: 'e1', orderId: 'o1' }, bigFile(7_000_000), 'bank');
    expect(invoke).toHaveBeenCalledWith('client-photo-shop', expect.objectContaining({ body: expect.objectContaining({ action: 'proof' }) }));
  });

  it('pay links and enrolment: a 7 MB screenshot reaches the server', async () => {
    const { PayDirectService } = await import('@/features/pay-direct/payDirectService');
    await PayDirectService.sendProof({ paymentRequestId: 'r1' } as never, bigFile(7_000_000), 'bit');
    expect(invoke).toHaveBeenCalledWith('client-pay-direct', expect.objectContaining({ body: expect.objectContaining({ action: 'proof' }) }));
  });

  it('every payment screenshot upload shrinks the picture before checking its size', async () => {
    const sources = import.meta.glob(['../features/**/*.ts', '../pages/**/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const proofUploads = Object.entries(sources).filter(([, src]) => /throw new \w+\('proof_too_big'\)/.test(src));
    expect(proofUploads.length).toBeGreaterThanOrEqual(2);
    for (const [path, src] of proofUploads) {
      const shrinkAt = src.indexOf('preparePaymentScreenshot(');
      const limitAt = src.indexOf("'proof_too_big'");
      expect(shrinkAt, path).toBeGreaterThan(-1);
      expect(shrinkAt, path).toBeLessThan(limitAt);
    }
  });
});
