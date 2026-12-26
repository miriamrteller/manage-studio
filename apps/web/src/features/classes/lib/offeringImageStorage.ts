import { supabase } from '@/lib/supabase';
import { shrinkImageFile } from '@/lib/shrinkImage';

const BUCKET = 'offering-images';
const CANONICAL_FILENAME = 'cover.webp';
const MAX_OUTPUT_PX = 1200;

export function offeringCoverPath(tenantId: string, offeringId: string): string {
  return `${tenantId}/${offeringId}/${CANONICAL_FILENAME}`;
}

export function getOfferingCoverPublicUrl(
  path: string | null | undefined,
  updatedAt?: string | null,
): string | null {
  if (!path) return null;
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  const base = data.publicUrl;
  if (!updatedAt) return base;
  return `${base}?v=${encodeURIComponent(updatedAt)}`;
}

/**
 * The class cover, redrawn as WebP with its longest side at most 1200px. Any size of photo
 * goes in: it is made smaller here, never refused for being big.
 */
export async function prepareCoverImageBlob(file: File): Promise<Blob> {
  const cover = await shrinkImageFile(file, {
    maxSide: MAX_OUTPUT_PX,
    keepBelowBytes: 0,
    output: 'image/webp',
    fallbackName: 'cover',
  });
  // Kept as it was: the browser couldn't open it, so it isn't a picture we can use.
  if (cover === file) throw new Error('errors.image_invalid_type');
  return cover;
}

export async function uploadOfferingCover(
  tenantId: string,
  offeringId: string,
  file: File,
  previousPath?: string | null,
): Promise<string> {
  const path = offeringCoverPath(tenantId, offeringId);
  const blob = await prepareCoverImageBlob(file);
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    upsert: true,
    contentType: 'image/webp',
    cacheControl: '3600',
  });

  if (error) {
    throw error;
  }

  if (previousPath && previousPath !== path) {
    await deleteOfferingCover(previousPath).catch(() => undefined);
  }

  return path;
}

export async function deleteOfferingCover(path: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) {
    throw error;
  }
}
