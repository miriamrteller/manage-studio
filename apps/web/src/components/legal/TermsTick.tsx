import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTenant } from '@/hooks/useTenant';
import { legalHasEnrolmentTerms, useTenantLegalProfile } from '@/legal/useLegalDocument';
import { useLegalLinks } from '@/legal/useLegalLinks';
import { isInternalLegalLink } from '@/lib/legalLinks';

/** A link to a legal page, opened in a new tab so the form keeps what was typed. */
export function LegalDocLink({ href, children }: { href: string; children: ReactNode }) {
  return isInternalLegalLink(href) ? (
    <Link to={href} target="_blank" rel="noopener noreferrer" className="underline">
      {children}
    </Link>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
      {children}
    </a>
  );
}

/** Hebrew "ל" joins the next word ("לתנאים"), so no space after it. */
function joinsWord(prefix: string): boolean {
  return /[\u0590-\u05FF]$/.test(prefix);
}

export interface TermsTickTarget {
  /** True when the studio has terms to agree to. */
  applies: boolean;
  termsHref: string | null;
  privacyHref: string | null;
}

/**
 * Whether the "I agree to the terms" tick applies on this studio's pages.
 * - `strict` (pay links, shop): only when the studio's legal details have loaded and its terms
 *   are published. If they can't be loaded, there is no tick, so the client can always pay.
 * - not strict (class sign-up, unchanged): as before, the tick shows while details are loading.
 */
export function useTermsTick(strict = false): TermsTickTarget {
  const tenant = useTenant();
  const links = useLegalLinks();
  const { data: legal } = useTenantLegalProfile();
  const termsHref = links.terms ?? null;
  const hasTerms = legal ? legalHasEnrolmentTerms(legal) : !strict;
  return {
    applies: !!tenant && !!termsHref && hasTerms && (!strict || !!legal),
    termsHref,
    privacyHref: links.privacy ?? null,
  };
}

/**
 * The one "I agree to the terms" tick, used by class sign-up, pay links and the shop.
 * Card companies need the client to agree actively before paying (lawyer list row 62).
 * Unticked by default. `showError` puts a kind message right under it.
 */
export function TermsTick({
  target,
  checked,
  onChange,
  termsLabel,
  showError = false,
  testId = 'terms-checkbox',
}: {
  target: TermsTickTarget;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The terms document's name in the sentence. */
  termsLabel: string;
  showError?: boolean;
  testId?: string;
}) {
  const { t } = useTranslation();
  if (!target.applies || !target.termsHref) return null;
  const errorId = `${testId}-error`;
  const prefix = t('legal.enrolment.agree_prefix');
  return (
    <div className="space-y-1">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-required="true"
          aria-invalid={showError || undefined}
          aria-describedby={showError ? errorId : undefined}
          data-testid={testId}
        />
        <span>
          {prefix}
          {joinsWord(prefix) ? '' : ' '}
          <LegalDocLink href={target.termsHref}>{termsLabel}</LegalDocLink>
          {target.privacyHref && (
            <>
              {t('legal.enrolment.read_prefix')} <LegalDocLink href={target.privacyHref}>{t('legal.docs.studio_privacy')}</LegalDocLink>
            </>
          )}
          .
        </span>
      </label>
      {showError && (
        <p id={errorId} role="alert" className="text-sm text-error">
          {t('legal.terms_tick.tick_first')}
        </p>
      )}
    </div>
  );
}
