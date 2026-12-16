import { router } from 'expo-router';
import { useEffect } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AppText, Button, Card } from '@/components';
import { useTheme } from '@/theme';

import { useBillingStore } from './billingStore';

/**
 * Prova finita: il coach (chat, voce, notifiche) si sblocca con l'acquisto una tantum.
 * I dati restano consultabili e condivisibili anche senza acquisto: sono dell'utente.
 * `mode="unlock"`: aperta di propria scelta (menu laterale, Opzioni) anche durante la prova.
 */
export function Paywall({ mode = 'expired' }: { mode?: 'expired' | 'unlock' }) {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const { price, busy, error, buy, restore, loadPrice } = useBillingStore();

  useEffect(() => {
    void loadPrice();
  }, [loadPrice]);

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, flexGrow: 1 }}>
      <View style={{ gap: spacing.sm, marginTop: spacing.xl }}>
        <AppText variant="title">
          {t(mode === 'unlock' ? 'billing.unlockTitle' : 'billing.title')}
        </AppText>
        <AppText tone="textMuted">
          {t(mode === 'unlock' ? 'billing.unlockBody' : 'billing.body')}
        </AppText>
      </View>
      <Card style={{ gap: spacing.sm }}>
        {(['coach', 'notifications', 'analyses', 'forever'] as const).map((k) => (
          <AppText key={k}>• {t(`billing.features.${k}`)}</AppText>
        ))}
      </Card>
      <Button
        label={price ? t('billing.buyPrice', { price }) : t('billing.buy')}
        icon="sparkles"
        loading={busy}
        onPress={() => void buy()}
      />
      {error ? (
        <AppText variant="caption" tone="danger">
          {t('billing.error')}
        </AppText>
      ) : null}
      <Button
        label={t('billing.restore')}
        variant="ghost"
        disabled={busy}
        onPress={async () => {
          const ok = await restore();
          if (!ok) Alert.alert(t('billing.restoreNone'));
        }}
      />
      <AppText variant="caption" tone="textMuted">
        {t('billing.note')}
      </AppText>
      <Button
        label={t('billing.terms')}
        variant="ghost"
        onPress={() => router.push({ pathname: '/settings/legal/[doc]', params: { doc: 'terms' } })}
      />
    </ScrollView>
  );
}
