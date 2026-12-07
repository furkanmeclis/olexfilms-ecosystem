import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/ui/button';
import { toast } from '@/ui/toast';

import { SharingUnavailableError, shareFeedbackZip } from './export';
import { useFeedback } from './store';

/** "Create ZIP and share": off while there is nothing to share. Records stay after sharing. */
export function ShareZipButton({ className, variant = 'outline' }: { className?: string; variant?: 'outline' | 'primary' }) {
  const { t } = useTranslation('feedback');
  const records = useFeedback((s) => s.records);
  const [busy, setBusy] = useState(false);

  const share = async () => {
    if (!records?.length) return;
    setBusy(true);
    try {
      await shareFeedbackZip(records, t('share_zip'));
    } catch (e) {
      toast.error(t('share_failed'), {
        description: e instanceof SharingUnavailableError ? t('needs_update') : e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      title={t('share_zip')}
      icon="share"
      variant={variant}
      disabled={!records?.length}
      loading={busy}
      onPress={() => void share()}
      className={className}
    />
  );
}
