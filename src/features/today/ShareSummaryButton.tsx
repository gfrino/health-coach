import { useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AppText, Button } from '@/components';
import { getDb } from '@/db';
import { useSettingsStore } from '@/store/settingsStore';
import { useTheme } from '@/theme';

/**
 * Condivide il riepilogo dei dati di salute con un'altra app (ChatGPT, note, email…) tramite il
 * foglio di condivisione del sistema. Parte solo quando l'utente lo tocca: niente server nostri.
 */
export function ShareSummaryButton() {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const [busy, setBusy] = useState(false);

  const share = async () => {
    setBusy(true);
    try {
      const { buildShareSummary } =
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('@/coach/chatEngine') as typeof import('@/coach/chatEngine');
      const { settings } = useSettingsStore.getState();
      const message = await buildShareSummary(
        await getDb(),
        settings,
        new Date(),
        t('today.shareSummaryHeader'),
      );
      await Share.share({ message, title: t('today.shareSummaryTitle') });
    } catch {
      Alert.alert(t('today.shareSummaryError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: spacing.xs }}>
      <Button
        label={t('today.shareSummary')}
        variant="secondary"
        icon="share"
        loading={busy}
        onPress={() => void share()}
      />
      <AppText variant="caption" tone="textMuted">
        {t('today.shareSummaryHint')}
      </AppText>
    </View>
  );
}
