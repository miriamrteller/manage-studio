import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { useTenant } from '@/hooks/useTenant';
import { useTranslation } from 'react-i18next';
import { startUpload } from '@/lib/uploadLog';
import { type GalleryEmailExtras, ShootGalleryService } from '../services/shootGalleryService';
import { languageOf } from '@shared/i18n/languages';

import { queryKeys } from '@/lib/queryKeys';
const SENT_KEY = 'job-gallery-sent';

/**
 * "Send gallery" for one shoot (resend: true, its button shows when it last went) or
 * several (already sent ones are skipped). The list, shoot pages and gallery state refresh.
 */
export function useSendShootGallery({ resend = false }: { resend?: boolean } = {}) {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ engagementIds, ...extras }: { engagementIds: string[] } & GalleryEmailExtras) =>
      ShootGalleryService.send(engagementIds, { resend, ...extras }),
    onSuccess: () => {
      // 'jobs' is useJobs' key: the list and every shoot page under it.
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs(tenant?.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobGallery() });
      void queryClient.invalidateQueries({ queryKey: [SENT_KEY] });
    },
  });
}

/**
 * The gallery email's standard main paragraph, in the language the email goes in (the
 * studio's language): the "Edit email text" box starts with it. Loaded only when the box opens.
 */
export function useGalleryEmailStandardBody(enabled: boolean) {
  const tenant = useTenant();
  const language = languageOf(tenant?.language_default);
  const skin = tenant?.skin ?? tenant?.vertical ?? null;
  const query = useQuery({
    queryKey: [...queryKeys.galleryEmailStandardBody(language), skin],
    queryFn: async () => {
      const { getStudioEmailStrings } = await import('@shared/i18n/email');
      return String(getStudioEmailStrings(language, 'gallery_ready', skin).body ?? '');
    },
    enabled,
    staleTime: Infinity,
  });
  return { body: query.data, language };
}

/** The name the gallery email is signed with, prefilled in the box (saved, else hers, else the studio's). */
export function useGalleryEmailSignature(enabled: boolean) {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.galleryEmailSignature(tenant?.id),
    queryFn: () => ShootGalleryService.signatureDefault(tenant!.id),
    enabled: enabled && Boolean(tenant?.id),
  });
  return { name: query.isPending && enabled ? null : (query.data ?? tenant?.name ?? '') };
}

/** Uploads the gallery email photo; returns its public address. Recorded in the upload log. */
export function useUploadGalleryEmailPhoto() {
  const tenant = useTenant();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: async (file: File) => {
      const attempt = startUpload('gallery_email_photo', file);
      try {
        if (!tenant?.id) throw new Error('no_tenant');
        const url = await ShootGalleryService.uploadEmailPhoto(tenant.id, file);
        attempt.finish();
        return url;
      } catch (err) {
        attempt.fail('save', err, t('pages.jobs.send_gallery.photo_failed'));
        throw err;
      }
    },
  });
}

/** engagement id -> when its gallery email last went. One query for the whole list. */
export function useGalleryLastSent(engagementIds: string[]) {
  const ids = [...engagementIds].sort();
  const query = useQuery({
    queryKey: [SENT_KEY, ids],
    queryFn: () => ShootGalleryService.lastSent(ids),
    enabled: ids.length > 0,
  });
  return query.data ?? new Map<string, string>();
}
