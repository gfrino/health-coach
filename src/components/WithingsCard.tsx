import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { getDb } from '@/db';
import { getWithingsDevices, type WithingsDevice } from '@/integrations/withings/api';
import {
  connectWithings,
  disconnectWithings,
  WithingsAuthError,
} from '@/integrations/withings/auth';
import { withingsDemoAvailable } from '@/integrations/withings/config';
import { resetWithingsSync, syncWithings, withingsLastSyncAt } from '@/integrations/withings/sync';
import { loadTokens } from '@/integrations/withings/tokenStore';
import { syncProfileBody } from '@/profile/body';
import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { BrandLogo } from './BrandLogo';
import { Button } from './Button';

const BATTERY_KEYS = ['high', 'medium', 'low'] as const;

/** Withings: collegamento OAuth, dispositivi dell'account, scollegamento. */
export function WithingsCard() {
  const { t, i18n } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [devices, setDevices] = useState<WithingsDevice[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    const tokens = await loadTokens();
    setConnectedAt(tokens?.connectedAt ?? null);
    if (!tokens) {
      setDevices(null);
      return;
    }
    setLastSync(await withingsLastSyncAt(await getDb()));
    try {
      setDevices(await getWithingsDevices());
    } catch (e) {
      if (e instanceof WithingsAuthError) {
        // Accesso revocato o scaduto: torna allo stato "da collegare".
        setConnectedAt(null);
        setDevices(null);
        Alert.alert('Withings', t('integrations.withings.reconnect'));
      } else {
        setDevices([]);
      }
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const syncNow = async () => {
    setSyncing(true);
    try {
      const db = await getDb();
      const report = await syncWithings(db, { force: true });
      if (report?.upserted) await syncProfileBody(db).catch(() => false);
      setLastSync(await withingsLastSyncAt(db));
    } catch (e) {
      if (e instanceof WithingsAuthError) await refresh();
      else Alert.alert('Withings', t('integrations.withings.syncError'));
    } finally {
      setSyncing(false);
    }
  };

  const connect = async (demo = false) => {
    setBusy(true);
    try {
      const result = await connectWithings({ demo });
      if (result === 'connected') {
        await refresh();
        // Primo import subito (tutto lo storico delle misure, ultimo anno di sonno).
        void syncNow();
      }
    } catch {
      Alert.alert('Withings', t('integrations.withings.error'));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    Alert.alert(
      t('integrations.withings.disconnectTitle'),
      t('integrations.withings.disconnectBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('integrations.withings.disconnect'),
          style: 'destructive',
          onPress: async () => {
            await disconnectWithings();
            await resetWithingsSync(await getDb());
            setConnectedAt(null);
            setLastSync(null);
            setDevices(null);
          },
        },
      ],
    );

  const batteryLabel = (battery?: string) => {
    const key = BATTERY_KEYS.find((k) => k === battery);
    return key ? t(`integrations.withings.battery.${key}`) : null;
  };

  const connected = connectedAt !== null;

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.lg,
        gap: spacing.sm,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <BrandLogo id="withings" />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="headline">Withings</AppText>
          <AppText variant="caption" tone={connected ? 'success' : 'textMuted'}>
            {connected
              ? t('integrations.withings.connectedSince', {
                  date: new Date(connectedAt).toLocaleDateString(i18n.language),
                })
              : t('integrations.withings.notConnected')}
          </AppText>
        </View>
      </View>
      <AppText variant="callout" tone="textMuted">
        {t('integrations.items.withings.data')}
      </AppText>

      {connected ? (
        <>
          <AppText variant="headline">{t('integrations.withings.devicesTitle')}</AppText>
          {devices === null ? (
            <AppText variant="callout" tone="textMuted">
              {t('integrations.withings.loadingDevices')}
            </AppText>
          ) : devices.length === 0 ? (
            <AppText variant="callout" tone="textMuted">
              {t('integrations.withings.noDevices')}
            </AppText>
          ) : (
            devices.map((d, i) => {
              const battery = batteryLabel(d.battery);
              return (
                <AppText key={`${d.model}-${i}`} variant="callout">
                  {battery ? `${d.model} · ${battery}` : d.model}
                </AppText>
              );
            })
          )}
          <AppText variant="caption" tone="textMuted">
            {syncing
              ? t('integrations.withings.syncing')
              : lastSync
                ? t('integrations.withings.lastSync', {
                    time: new Date(lastSync).toLocaleString(i18n.language, {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    }),
                  })
                : t('integrations.lastSyncNever')}
          </AppText>
          <Button
            label={t('integrations.withings.syncNow')}
            variant="secondary"
            loading={syncing}
            onPress={() => void syncNow()}
          />
          <Button
            label={t('integrations.withings.disconnect')}
            variant="ghost"
            onPress={disconnect}
          />
          <AppText variant="caption" tone="textMuted">
            {t('integrations.withings.revokeHint')}
          </AppText>
        </>
      ) : (
        <>
          <Button
            label={t('integrations.withings.connect')}
            loading={busy}
            onPress={() => void connect()}
          />
          {withingsDemoAvailable() ? (
            <Button
              label={t('integrations.withings.connectDemo')}
              variant="ghost"
              disabled={busy}
              onPress={() => void connect(true)}
            />
          ) : null}
          <AppText variant="caption" tone="textMuted">
            {t('integrations.withings.privacyNote')}
          </AppText>
        </>
      )}
    </View>
  );
}
