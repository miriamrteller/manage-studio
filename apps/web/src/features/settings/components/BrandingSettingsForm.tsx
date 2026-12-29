import { ColourPresets } from '@/components/colour/ColourPresets';
import React, { useState, useRef } from 'react';
import { useEditedOver } from '@/hooks/useEditedOver';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import queryClient from '@/lib/query-client';
import { TENANT_ASSETS_BUCKET, logoPathFromUrl } from '@/lib/tenantLogoStorage';
import { MAX_LOGO_BYTES, prepareLogoFile, uploadTenantLogo } from '@/lib/tenantLogoUpload';
import { ChromeStyleSettings } from './ChromeStyleSettings';
import { FONT_PAIRS, FontPairId, resolveFontPair } from '@/hooks/useFontLoader';

import { queryKeys } from '@/lib/queryKeys';
interface BrandingFormData {
  primary_color: string;
  accent_color: string;
  font_pair: FontPairId;
}

export function BrandingSettingsForm() {
  const { t } = useTranslation();
  const tenant = useTenant();

  const { values: formData, edit, settle } = useEditedOver<BrandingFormData>({
    primary_color: tenant?.white_label?.primary_color ?? '#6366f1',
    accent_color: tenant?.white_label?.accent_color ?? '#ec4899',
    // No choice yet → the OpalSwift pairing, shown selected and changeable.
    font_pair: resolveFontPair(tenant?.font_pair).id,
  });

  const kept = useKeptTyping({ key: 'branding', values: formData, restore: edit, ready: !!tenant });

  const [isUploadingLight, setIsUploadingLight] = useState(false);
  const [isUploadingDark, setIsUploadingDark] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const lightInputRef = useRef<HTMLInputElement>(null);
  const darkInputRef = useRef<HTMLInputElement>(null);

  const saveBrandingMutation = useMutation({
    mutationFn: async (data: BrandingFormData) => {
      if (!tenant) throw new Error('No tenant');
      const { error } = await supabase
        .from('tenants')
        .update({
          primary_color: data.primary_color,
          accent_color: data.accent_color,
          font_pair: data.font_pair,
        })
        .eq('id', tenant.id);
      if (error) throw error;
    },
    onSuccess: async (_data, stored) => {
      kept.done();
      await queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
      settle(stored);
    },
  });

  const handleColorChange = (field: 'primary_color' | 'accent_color', value: string) => {
    edit({ [field]: value });
  };

  const handleFontPairChange = (value: FontPairId) => {
    edit({ font_pair: value });
  };

  const handleSaveBranding = () => {
    saveBrandingMutation.mutate(formData);
  };

  /** Remove the replaced logo file (best effort; the tenant row is what counts). */
  const removeOldLogo = async (oldUrl: string | null | undefined, newUrl: string | null) => {
    if (!tenant) return;
    const oldPath = logoPathFromUrl(oldUrl, tenant.id);
    if (!oldPath || oldPath === logoPathFromUrl(newUrl, tenant.id)) return;
    try {
      await supabase.storage.from(TENANT_ASSETS_BUCKET).remove([oldPath]);
    } catch {
      // Left behind; harmless.
    }
  };

  const handleFileSelect = async (
    event: React.ChangeEvent<HTMLInputElement>,
    variant: 'light' | 'dark'
  ) => {
    const picked = event.target.files?.[0];
    if (!picked || !tenant) return;

    setUploadError(null);

    // A big logo is made smaller first (kept sharp and see-through); only one that still can't fit is refused.
    const file = await prepareLogoFile(picked);
    if (file.size > MAX_LOGO_BYTES) {
      setUploadError(t('settings.branding.fileTooLarge', 'File too large (max 2MB)'));
      return;
    }

    const setUploading = variant === 'light' ? setIsUploadingLight : setIsUploadingDark;
    setUploading(true);

    try {
      const previousUrl = variant === 'light' ? tenant.logo_url : tenant.logo_dark_url;
      const publicUrl = await uploadTenantLogo(tenant.id, file, variant);

      await removeOldLogo(previousUrl, publicUrl);
      queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
    } catch (err) {
      setUploadError(
        t('settings.branding.uploadFailed', 'Upload failed. Please try again.')
      );
      console.error('Logo upload error:', err);
    } finally {
      setUploading(false);
      if (event.target) {
        event.target.value = '';
      }
    }
  };

  const handleRemoveLogo = async (variant: 'light' | 'dark') => {
    if (!tenant) return;

    const updateField = variant === 'light' ? 'logo_url' : 'logo_dark_url';
    const toneField = variant === 'light' ? 'logo_tone' : 'logo_dark_tone';
    const setUploading = variant === 'light' ? setIsUploadingLight : setIsUploadingDark;

    setUploading(true);

    try {
      const { error } = await supabase
        .from('tenants')
        .update({ [updateField]: null, [toneField]: null })
        .eq('id', tenant.id);

      if (error) throw error;

      await removeOldLogo(variant === 'light' ? tenant.logo_url : tenant.logo_dark_url, null);

      queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
    } catch (err) {
      console.error('Remove logo error:', err);
    } finally {
      setUploading(false);
    }
  };

  if (!tenant) {
    return null;
  }

  return (
    <div className="space-y-8">
      <KeptTyping kept={kept} />
      {/* Section 1: Colors */}
      <section>
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-4">
          {t('settings.branding.colors', 'Colors')}
        </h2>
        <div className="mb-6">
          <ColourPresets
            primary={formData.primary_color}
            accent={formData.accent_color}
            onPick={(primary, accent) =>
              edit({ primary_color: primary, accent_color: accent })
            }
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <label
              htmlFor="primary-color"
              className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2"
            >
              {t('settings.branding.primaryColor', 'Primary Color')}
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                id="primary-color"
                value={formData.primary_color}
                onChange={(e) => handleColorChange('primary_color', e.target.value)}
                className="h-10 w-14 cursor-pointer rounded border border-[var(--border-default)] bg-[var(--surface-raised)]"
              />
              <input
                type="text"
                dir="ltr"
                aria-label={t('settings.branding.primaryColor', 'Primary Color')}
                value={formData.primary_color}
                onChange={(e) => handleColorChange('primary_color', e.target.value)}
                className="flex-1 h-10 px-3 rounded border border-[var(--border-default)] bg-[var(--surface-raised)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--state-focus)]"
                pattern="^#[0-9A-Fa-f]{6}$"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="accent-color"
              className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2"
            >
              {t('settings.branding.accentColor', 'Accent Color')}
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                id="accent-color"
                value={formData.accent_color}
                onChange={(e) => handleColorChange('accent_color', e.target.value)}
                className="h-10 w-14 cursor-pointer rounded border border-[var(--border-default)] bg-[var(--surface-raised)]"
              />
              <input
                type="text"
                dir="ltr"
                aria-label={t('settings.branding.accentColor', 'Accent Color')}
                value={formData.accent_color}
                onChange={(e) => handleColorChange('accent_color', e.target.value)}
                className="flex-1 h-10 px-3 rounded border border-[var(--border-default)] bg-[var(--surface-raised)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--state-focus)]"
                pattern="^#[0-9A-Fa-f]{6}$"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Font Pair */}
      <section>
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-4">
          {t('settings.branding.fontPair', 'Font Pair')}
        </h2>
        <fieldset>
          <legend className="text-sm text-[var(--color-text-secondary)] mb-3">
            {t('settings.branding.fontPairHint')}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(Object.values(FONT_PAIRS)).map((pair) => {
              const heading = pair.heading ?? { en: pair.en, he: pair.he };
              const selected = formData.font_pair === pair.id;
              const headingStyle = (family: string) => ({
                fontFamily: `"${family}", sans-serif`,
                fontSynthesis: pair.headingSingleWeight ? 'none' : undefined,
              });
              return (
                <label
                  key={pair.id}
                  className={`block cursor-pointer rounded-lg border p-4 bg-[var(--surface-raised)] focus-within:ring-2 focus-within:ring-[var(--state-focus)] ${
                    selected ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary)]' : 'border-[var(--border-default)]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="font-pair"
                      value={pair.id}
                      checked={selected}
                      onChange={() => handleFontPairChange(pair.id)}
                    />
                    <span className="text-sm font-medium text-[var(--color-text-primary)]">
                      {t(`settings.branding.fontPairs.${pair.id}`, pair.name)}
                    </span>
                  </span>
                  <span className="block text-xs text-[var(--color-text-secondary)] mt-1" dir="ltr">
                    {t('settings.branding.fontPairFonts', {
                      heading: heading.en === heading.he ? heading.en : `${heading.en} / ${heading.he}`,
                      body: `${pair.en} / ${pair.he}`,
                    })}
                  </span>
                  {/* Previews: text only. A pair's font files download only where its text is shown. */}
                  <span className="block mt-3 space-y-2" aria-hidden="true">
                    <span className="block" dir="ltr" lang="en">
                      <span className="block text-lg font-semibold text-[var(--color-text-primary)]" style={headingStyle(heading.en)}>
                        {t('settings.branding.fontPreviewHeadingEn')}
                      </span>
                      <span className="block text-sm text-[var(--color-text-primary)]" style={{ fontFamily: `"${pair.en}", sans-serif` }}>
                        {t('settings.branding.fontPreviewBodyEn')}
                      </span>
                    </span>
                    <span className="block" dir="rtl" lang="he">
                      <span className="block text-lg font-semibold text-[var(--color-text-primary)]" style={headingStyle(heading.he)}>
                        {t('settings.branding.fontPreviewHeadingHe')}
                      </span>
                      <span className="block text-sm text-[var(--color-text-primary)]" style={{ fontFamily: `"${pair.he}", sans-serif` }}>
                        {t('settings.branding.fontPreviewBodyHe')}
                      </span>
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </section>

      {/* Save Button for Colors + Font */}
      <div className="pt-4 border-t border-[var(--border-subtle)]">
        <Button
          onClick={handleSaveBranding}
          disabled={saveBrandingMutation.isPending}
          className="bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white px-6"
        >
          {saveBrandingMutation.isPending
            ? t('common.saving', 'Saving...')
            : t('common.saveChanges', 'Save Changes')}
        </Button>
        {saveBrandingMutation.isSuccess && (
          <span className="ms-3 text-sm text-[var(--color-success)]">
            {t('common.saved', 'Saved!')}
          </span>
        )}
        {saveBrandingMutation.isError && (
          <span className="ms-3 text-sm text-[var(--color-error)]">
            {t('common.saveFailed', 'Save failed. Please try again.')}
          </span>
        )}
      </div>

      {/* Header & footer style + logo contrast */}
      <ChromeStyleSettings />

      {/* Section 3: Logo Upload */}
      <section className="pt-6 border-t border-[var(--border-subtle)]">
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-4">
          {t('settings.branding.logos', 'Logos')}
        </h2>

        {uploadError && (
          <div className="mb-4 p-3 rounded bg-[var(--color-error)]/10 border border-[var(--color-error)] text-[var(--color-error)] text-sm">
            {uploadError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Light Logo */}
          <div className="p-4 rounded-lg border border-[var(--border-default)] bg-[var(--surface-raised)]">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)] mb-3">
              {t('settings.branding.lightLogo', 'Light Mode Logo')}
            </h3>
            <p className="text-xs text-[var(--color-text-secondary)] mb-4">
              {t(
                'settings.branding.lightLogoDescription',
                'Displayed on light backgrounds. PNG, JPEG, SVG, or WebP (max 2MB).'
              )}
            </p>

            {tenant.logo_url ? (
              <div className="space-y-3">
                <div className="p-3 rounded bg-white border border-[var(--border-subtle)] flex items-center justify-center min-h-[80px]">
                  <img
                    src={tenant.logo_url}
                    alt={tenant.name}
                    className="h-12 max-w-[200px] object-contain rounded"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => lightInputRef.current?.click()}
                    disabled={isUploadingLight}
                    className="flex-1"
                  >
                    {t('settings.branding.replaceLogo', 'Replace')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleRemoveLogo('light')}
                    disabled={isUploadingLight}
                    className="text-[var(--color-error)] border-[var(--color-error)] hover:bg-[var(--color-error)]/10"
                  >
                    {t('settings.branding.removeLogo', 'Remove')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="outline"
                onClick={() => lightInputRef.current?.click()}
                disabled={isUploadingLight}
                className="w-full"
              >
                {isUploadingLight
                  ? t('settings.branding.uploading', 'Uploading...')
                  : t('settings.branding.uploadLogo', 'Upload Logo')}
              </Button>
            )}

            <input
              ref={lightInputRef}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,image/webp"
              onChange={(e) => handleFileSelect(e, 'light')}
              className="sr-only"
              aria-label={t('settings.branding.uploadLightLogo', 'Upload light mode logo')}
            />
          </div>

          {/* Dark Logo */}
          <div className="p-4 rounded-lg border border-[var(--border-default)] bg-[var(--surface-raised)]">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)] mb-3">
              {t('settings.branding.darkLogo', 'Dark Mode Logo')}
            </h3>
            <p className="text-xs text-[var(--color-text-secondary)] mb-4">
              {t(
                'settings.branding.darkLogoDescription',
                'Displayed on dark backgrounds. PNG, JPEG, SVG, or WebP (max 2MB).'
              )}
            </p>

            {tenant.logo_dark_url ? (
              <div className="space-y-3">
                <div className="p-3 rounded bg-gray-900 border border-[var(--border-subtle)] flex items-center justify-center min-h-[80px]">
                  <img
                    src={tenant.logo_dark_url}
                    alt={`${tenant.name} (dark)`}
                    className="h-12 max-w-[200px] object-contain rounded"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => darkInputRef.current?.click()}
                    disabled={isUploadingDark}
                    className="flex-1"
                  >
                    {t('settings.branding.replaceLogo', 'Replace')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleRemoveLogo('dark')}
                    disabled={isUploadingDark}
                    className="text-[var(--color-error)] border-[var(--color-error)] hover:bg-[var(--color-error)]/10"
                  >
                    {t('settings.branding.removeLogo', 'Remove')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="outline"
                onClick={() => darkInputRef.current?.click()}
                disabled={isUploadingDark}
                className="w-full"
              >
                {isUploadingDark
                  ? t('settings.branding.uploading', 'Uploading...')
                  : t('settings.branding.uploadLogo', 'Upload Logo')}
              </Button>
            )}

            <input
              ref={darkInputRef}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,image/webp"
              onChange={(e) => handleFileSelect(e, 'dark')}
              className="sr-only"
              aria-label={t('settings.branding.uploadDarkLogo', 'Upload dark mode logo')}
            />
          </div>
        </div>
      </section>
    </div>
  );
}