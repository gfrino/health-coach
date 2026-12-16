import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Paywall } from '@/billing/Paywall';
import { useBillingStore } from '@/billing/billingStore';
import { Icon } from '@/components';
import { useTheme } from '@/theme';

/**
 * Sblocca Alba / Ripristina acquisto, aperta dal menu laterale o da Opzioni: stesso acquisto
 * del paywall del coach, raggiungibile anche durante la prova e dagli utenti storici.
 */
export default function UnlockScreen() {
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const purchased = useBillingStore((s) => s.status === 'purchased');

  // Acquisto o ripristino riuscito: la schermata ha finito il suo compito.
  useEffect(() => {
    if (purchased) closeUnlock();
  }, [purchased]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <View style={{ alignItems: 'flex-end', paddingHorizontal: spacing.md }}>
        <Pressable
          onPress={closeUnlock}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          hitSlop={10}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? colors.primarySoft : 'transparent',
          })}
        >
          <Icon name="close" color={colors.text} />
        </Pressable>
      </View>
      <View style={{ flex: 1, paddingBottom: insets.bottom }}>
        <Paywall mode="unlock" />
      </View>
    </View>
  );
}

function closeUnlock() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
