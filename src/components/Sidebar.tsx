import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';

import { useBillingStore } from '@/billing/billingStore';
import { appVersion } from '@/config/env';
import { haptic } from '@/lib/haptics';
import { useSettingsStore } from '@/store/settingsStore';
import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon, type AppIconName } from './Icon';
import { ProfileAvatar } from '@/profile/ProfileAvatar';

/**
 * Menu laterale (in alto a sinistra): Il mio profilo (con la foto), Oggi, Cartella clinica,
 * Integrazioni, Provider AI, Health Partners; in fondo la versione dello store e Opzioni.
 */
export const useSidebar = create<{ open: boolean }>(() => ({ open: false }));
export const openSidebar = () => {
  haptic.tap();
  useSidebar.setState({ open: true });
};
const closeSidebar = () => useSidebar.setState({ open: false });

/** Oggi e Cartella clinica sono la stessa schermata (/me) con una sezione diversa. */
const ITEMS: {
  route: '/profile' | '/me' | '/integrations' | '/ai' | '/partners' | '/settings';
  section?: 'today' | 'records';
  icon: AppIconName;
  key: string;
}[] = [
  { route: '/profile', icon: 'me', key: 'profileSettings.title' },
  { route: '/me', section: 'today', icon: 'today', key: 'tabs.today' },
  { route: '/me', section: 'records', icon: 'records', key: 'tabs.records' },
  { route: '/integrations', icon: 'integrations', key: 'tabsShort.integrations' },
  { route: '/ai', icon: 'sparkles', key: 'tabs.ai' },
  { route: '/partners', icon: 'heart', key: 'partners.title' },
  { route: '/settings', icon: 'settings', key: 'tabsShort.settings' },
];

/** Pulsante ☰ per l'header delle schermate principali. */
export function MenuButton() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={openSidebar}
      accessibilityRole="button"
      accessibilityLabel={t('sidebar.open')}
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
      <Icon name="menu" color={colors.text} />
    </Pressable>
  );
}

export function Sidebar() {
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const open = useSidebar((s) => s.open);
  const coachName = useSettingsStore((s) => s.settings.coach.name);
  const trial = useBillingStore((s) => (s.status === 'trial' ? s.daysLeft : null));
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ section?: string }>();
  // Su /me senza sezione (o su un referto) vale quella mostrata: Oggi di default, Cartella per i referti.
  const shownSection = pathname.startsWith('/me/report')
    ? 'records'
    : params.section === 'records'
      ? 'records'
      : 'today';
  const panelWidth = Math.min(320, width * 0.8);
  const [x] = useState(() => new Animated.Value(-320));

  useEffect(() => {
    if (open) {
      x.setValue(-panelWidth);
      Animated.timing(x, { toValue: 0, duration: 220, useNativeDriver: true }).start();
    }
  }, [open, panelWidth, x]);

  const close = (then?: () => void) =>
    Animated.timing(x, { toValue: -panelWidth, duration: 180, useNativeDriver: true }).start(() => {
      closeSidebar();
      then?.();
    });

  const renderItem = (it: (typeof ITEMS)[number]) => {
    const active = pathname.startsWith(it.route) && (!it.section || it.section === shownSection);
    return (
      <Pressable
        key={`${it.route}-${it.section ?? ''}`}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => {
          haptic.select();
          // Prima la navigazione, poi la chiusura: durante la chiusura animata del
          // Modal iOS ignorerebbe il cambio di schermata.
          router.navigate(
            it.section ? { pathname: it.route, params: { section: it.section } } : it.route,
          );
          closeSidebar();
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          minHeight: 52,
          paddingHorizontal: spacing.md,
          borderRadius: radius.md,
          backgroundColor: active || pressed ? colors.primarySoft : 'transparent',
        })}
      >
        {it.route === '/profile' ? (
          <ProfileAvatar size={26} />
        ) : (
          <Icon name={it.icon} color={active ? colors.primary : colors.text} />
        )}
        <AppText variant="headline" style={{ color: active ? colors.primary : colors.text }}>
          {t(it.key as 'tabs.today')}
        </AppText>
      </Pressable>
    );
  };

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => close()}>
      <Pressable
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }}
        onPress={() => close()}
        accessibilityRole="button"
        accessibilityLabel={t('sidebar.close')}
      >
        <Animated.View
          onStartShouldSetResponder={() => true}
          style={{
            width: panelWidth,
            height: '100%',
            backgroundColor: colors.background,
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.lg,
            // Il pannello sta sul bordo sinistro: rispetta l'eventuale margine di quel lato.
            paddingLeft: insets.left + spacing.md,
            paddingRight: spacing.md,
            gap: spacing.xs,
            transform: [{ translateX: x }],
          }}
        >
          <View style={{ paddingHorizontal: spacing.sm, marginBottom: spacing.lg }}>
            {/* Dentro l'app il nome è quello scelto per il coach; AlbA resta su icona e store. */}
            <AppText variant="title" style={{ color: colors.primary }}>
              {coachName}
            </AppText>
            <AppText variant="caption" tone="textMuted">
              {t('sidebar.subtitle')}
            </AppText>
          </View>
          {ITEMS.filter((it) => it.route !== '/settings').map(renderItem)}
          {/* Opzioni in fondo, con sopra la versione installata (quella dello store). */}
          <View style={{ flex: 1 }} />
          <AppText
            variant="caption"
            tone="textMuted"
            style={{ paddingHorizontal: spacing.md, marginBottom: spacing.xs }}
          >
            {t('sidebar.version', { version: appVersion })}
          </AppText>
          {trial != null ? (
            // Toccando i giorni di prova si apre lo sblocco: si può acquistare prima della fine.
            <Pressable
              onPress={() => {
                closeSidebar();
                router.push('/unlock');
              }}
              accessibilityRole="button"
              accessibilityHint={t('billing.unlockTitle')}
              hitSlop={6}
              style={({ pressed }) => ({
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
                marginBottom: spacing.xs,
                borderRadius: radius.md,
                backgroundColor: pressed ? colors.primarySoft : 'transparent',
              })}
            >
              <AppText variant="caption" tone="primary" numberOfLines={1}>
                {t('billing.trialLeft', { count: trial })}
              </AppText>
              <AppText
                variant="caption"
                tone="primary"
                numberOfLines={1}
                style={{ fontWeight: '600' }}
              >
                {t('billing.unlockTitle')} ›
              </AppText>
            </Pressable>
          ) : null}
          {ITEMS.filter((it) => it.route === '/settings').map(renderItem)}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
