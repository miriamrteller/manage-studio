/** Where a lead came from (leads.channel). */
export const LEAD_CHANNELS = [
  'email', 'website', 'whatsapp', 'linkedin', 'instagram',
  'facebook', 'google', 'sms', 'flyer', 'direct',
  'phone', 'walk_in', 'referral', 'other',
] as const;
export type LeadChannel = (typeof LEAD_CHANNELS)[number];
