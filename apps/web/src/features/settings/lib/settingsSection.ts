import type React from 'react';
import type { LucideIcon } from 'lucide-react';

/** One part of the studio's Settings page (TenantSettingsPage). */
export interface SettingsSection {
  id: string;
  /** i18n key for the tab label; vertical overlays (e.g. photographer) can override it. */
  labelKey: string;
  /** English fallback if the key is missing. */
  label: string;
  icon: LucideIcon;
  component: React.ComponentType;
}
