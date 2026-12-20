import { Stack } from 'expo-router/stack';
import { Linking, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AppText, Button, Card, Screen } from '@/components';
import { HEALTH_PARTNERS } from '@/partners/partners';
import { useTheme } from '@/theme';

/** Health Partners: prodotti consigliati, con il link di acquisto in evidenza. */
export default function HealthPartnersScreen() {
  const { t } = useTranslation();
  const { spacing } = useTheme();

  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: t('partners.title') }} />
      <Screen menu title={t('partners.title')}>
        <AppText tone="textMuted">{t('partners.intro')}</AppText>
        {HEALTH_PARTNERS.map((p) => (
          <Card key={p.id}>
            <View style={{ alignItems: 'flex-start', paddingVertical: spacing.xs }}>
              <p.Logo width={110} />
            </View>
            {/* Il link di acquisto sta sopra la descrizione, così si vede subito. */}
            <Button
              label={t('partners.buy', { name: p.name })}
              icon="globe"
              onPress={() => Linking.openURL(p.url)}
              accessibilityHint={t('partners.buyHint')}
            />
            <AppText variant="callout">
              {t(`partners.${p.id}.description` as 'partners.im8.description')}
            </AppText>
          </Card>
        ))}
        <AppText variant="caption" tone="textMuted">
          {t('partners.note')}
        </AppText>
      </Screen>
    </>
  );
}
