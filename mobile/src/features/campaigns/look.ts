import type { IconName } from '@/ui/icons';
import type { StatusTone } from '@/ui/status-pill';

import { type CampaignChannel, type CampaignStatus, campaignTone } from './lib';

/** Status color of the redesign: scheduled and sending are "being worked on" (blue). */
export function campaignLookTone(status: CampaignStatus): StatusTone {
  if (status === 'scheduled' || status === 'sending') return 'info';
  return campaignTone(status);
}

export const CHANNEL_ICONS: Record<CampaignChannel, IconName> = {
  push: 'bell',
  whatsapp: 'message',
  email: 'mail',
};
