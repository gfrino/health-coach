import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Pressable, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAIErrorText } from '@/ai/errorText';

import { AppText, Icon } from '@/components';
import { haptic } from '@/lib/haptics';
import { useKeepAwake } from '@/lib/keepAwake';
import { useSettingsStore } from '@/store/settingsStore';
import { useTheme } from '@/theme';
import { NatureWaves, WAVES_BACKGROUND, WavesBoundary } from '@/voice/NatureWaves';
import { useVoiceConversation } from '@/voice/useVoiceConversation';
import type { WaveMode } from '@/voice/waves';

/**
 * Conversazione a voce a schermo intero: un'alba con righe chiare che ondeggiano con la voce (NatureWaves),
 * testo di ciò che si dice sotto, microfono e chiusura in basso.
 */
export default function VoiceScreen() {
  const { t } = useTranslation();
  const aiErrorText = useAIErrorText();
  const { spacing, radius } = useTheme();
  const coachName = useSettingsStore((s) => s.settings.coach.name);
  const { c } = useLocalSearchParams<{ c: string }>();
  const v = useVoiceConversation(c ?? null, () => undefined);
  // Schermo acceso finché si parla: se si spegne, iOS sospende l'app e taglia l'audio.
  useKeepAwake('voice-mode');

  // Avvio automatico all'apertura; alla chiusura la sessione si ferma.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void v.start();
  }, [v]);

  const close = () => {
    haptic.press();
    v.stop();
    router.back();
  };

  // Volume della voce per le onde: 10 letture al secondo, senza re-render.
  const level = useSharedValue(-1);
  const readLevel = v.readLevel;
  useEffect(() => {
    let alive = true;
    const id = setInterval(() => {
      void readLevel().then((l) => {
        if (alive) level.value = l ?? -1;
      });
    }, 100);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [readLevel, level]);
  const waveMode: WaveMode = v.state === 'ended' ? 'idle' : v.state;

  const status = v.error
    ? `${aiErrorText(v.error.code)}${v.engine === 'realtime' ? ` ${t('voiceMode.retry')}` : ''}`
    : v.tool === 'save_journal_entry'
      ? t('chat.savingJournal')
      : v.tool === 'create_program' || v.tool === 'update_program'
        ? t('chat.savingProgram')
        : v.tool === 'remember'
          ? t('chat.savingMemory')
          : v.tool === 'create_recipe' || v.tool === 'update_recipe'
            ? t('chat.savingRecipe')
            : v.tool === 'log_food' || v.tool === 'delete_food_entry' || v.tool === 'set_food_day'
              ? t('chat.savingFood')
              : v.tool
                ? t('chat.readingData')
                : v.state === 'idle' && v.voiceError
                  ? t(`voice.errors.${v.voiceError}`)
                  : t(`voiceMode.state.${v.state}`);

  const canTap = v.engine === 'loop' ? !v.error : !!v.error;

  return (
    <View style={{ flex: 1, backgroundColor: WAVES_BACKGROUND }}>
      <StatusBar style="light" />
      <WavesBoundary>
        <NatureWaves mode={waveMode} level={level} dimmed={v.muted || !!v.error} />
      </WavesBoundary>
      <SafeAreaView
        style={{ flex: 1, padding: spacing.lg }}
        // Anche i lati: sullo schermo esterno di iPhone Duo la barra di stato è verticale.
        edges={['top', 'bottom', 'left', 'right']}
      >
        <View style={{ alignItems: 'center', gap: spacing.xs }}>
          <AppText variant="headline" style={{ color: ON_WAVES }}>
            {coachName}
          </AppText>
          <AppText variant="caption" align="center" style={{ color: ON_WAVES_MUTED }}>
            {v.engine === 'realtime' ? t('voiceMode.engineRealtime') : t('voiceMode.engineLoop')}
          </AppText>
        </View>

        {/* Tutto il centro è il "pulsante": le onde ci passano in mezzo. */}
        <Pressable
          style={{ flex: 1, justifyContent: 'center' }}
          onPress={
            canTap
              ? () => {
                  haptic.tap();
                  v.tap();
                }
              : undefined
          }
          accessibilityRole={canTap ? 'button' : undefined}
          accessibilityLabel={status}
          accessibilityHint={canTap ? t('voiceMode.tapHint') : undefined}
        />

        <View style={{ gap: spacing.md, alignItems: 'center', minHeight: 150 }}>
          <AppText
            variant="headline"
            align="center"
            accessibilityLiveRegion="polite"
            style={{ color: v.error ? ERROR_ON_WAVES : ON_WAVES }}
          >
            {status}
          </AppText>
          {v.userText ? (
            <AppText
              variant="callout"
              align="center"
              numberOfLines={3}
              style={{ color: ON_WAVES_MUTED }}
            >
              “{v.userText}”
            </AppText>
          ) : null}
          {v.coachText ? (
            <AppText align="center" numberOfLines={5} style={{ color: ON_WAVES }}>
              {v.coachText}
            </AppText>
          ) : null}
        </View>

        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'center',
            alignItems: 'center',
            gap: spacing.xl,
            marginTop: spacing.lg,
          }}
        >
          {v.engine === 'realtime' ? (
            <Pressable
              onPress={() => {
                haptic.select();
                v.toggleMute();
              }}
              accessibilityRole="button"
              accessibilityLabel={v.muted ? t('voiceMode.unmute') : t('voiceMode.mute')}
              accessibilityState={{ selected: v.muted }}
              style={{
                width: 64,
                height: 64,
                borderRadius: radius.pill,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: v.muted ? ON_WAVES : GLASS,
                borderWidth: 1,
                borderColor: GLASS_BORDER,
              }}
            >
              <Icon name="mic" color={v.muted ? WAVES_BACKGROUND : ON_WAVES} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={t('voiceMode.end')}
            style={{
              width: 64,
              height: 64,
              borderRadius: radius.pill,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: GLASS,
              borderWidth: 1,
              borderColor: GLASS_BORDER,
            }}
          >
            <Icon name="close" color={ON_WAVES} />
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

/** Testi e pulsanti sopra le onde: lo sfondo è sempre scuro, anche col tema chiaro. */
const ON_WAVES = '#EEF5EF';
const ON_WAVES_MUTED = '#B4C7BB';
const GLASS = 'rgba(238, 245, 239, 0.12)';
const GLASS_BORDER = 'rgba(238, 245, 239, 0.22)';
const ERROR_ON_WAVES = '#F2B8B5';
