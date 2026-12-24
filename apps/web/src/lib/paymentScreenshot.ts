import { PROOF_KEEP_BELOW_BYTES, PROOF_MAX_BYTES, PROOF_MAX_PIXELS, PROOF_MAX_SHORT_SIDE } from '@shared/paymentMethods';
import { shrinkImageFile } from '@/lib/shrinkImage';

/**
 * A client's payment screenshot, made small enough to send (JPEG, short side up to 1600px, long screenshots kept at full width) before
 * any type or size check. Used by every payment screenshot upload (photo orders, pay links,
 * enrolment), so a big screenshot or a phone photo of a screen goes in instead of being refused.
 */
export function preparePaymentScreenshot(file: File): Promise<File> {
  return shrinkImageFile(file, {
    maxShortSide: PROOF_MAX_SHORT_SIDE,
    maxPixels: PROOF_MAX_PIXELS,
    keepBelowBytes: PROOF_KEEP_BELOW_BYTES,
    maxBytes: PROOF_MAX_BYTES,
    fallbackName: 'payment',
  });
}
