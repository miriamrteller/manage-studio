import { useTenantLegalProfile } from '@/legal/useLegalDocument';
import type { TenantLegalProfile } from '@/legal/useLegalDocument';

export interface StudioContact {
  email: string | null;
  phone: string | null;
}

/**
 * How a client reaches the studio: its email, and its phone once the studio's legal pages are
 * published (the phone is on them). One rule for the home page's Contact box and the
 * "This link has stopped working" box.
 */
export function studioContactFrom(legal: TenantLegalProfile | null): StudioContact {
  const phone = legal?.published ? legal.profile?.phone : undefined;
  return {
    email: legal?.contactEmail?.trim() || null,
    phone: phone?.trim() || null,
  };
}

export function useStudioContact(): StudioContact {
  const { data } = useTenantLegalProfile();
  return studioContactFrom(data);
}
