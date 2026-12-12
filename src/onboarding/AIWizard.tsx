import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { OnDeviceAvailability } from 'on-device-ai';

import { deviceEngineName, isDeviceUnsupported } from '@/ai/providers/device';
import { AppText, Button, Card, Icon } from '@/components';
import { BrandLogo } from '@/components/BrandLogo';
import { CloudAISetup } from '@/components/CloudAISetup';
import { DeviceAISetup } from '@/components/DeviceAISetup';
import { useScrollIntoView } from '@/components/ScrollIntoView';
import type { CloudAIProviderId } from '@/config/settingsSchema';
import { useSettingsStore } from '@/store/settingsStore';
import { useTheme } from '@/theme';

import { nextStage, type WizardStage } from './wizard';

interface Props {
  /** true quando si può proseguire: AI collegata oppure scelto di configurarla più tardi. */
  onReadyChange: (ready: boolean) => void;
}

/** Domande sì/no per scegliere l'AI senza dover sapere cos'è una chiave API (vedi `wizard.ts`). */
export function AIWizard({ onReadyChange }: Props) {
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const ai = useSettingsStore((s) => s.settings.ai);
  const [stage, setStage] = useState<WizardStage>(
    ai.provider && ai.provider !== 'device' ? 'cloud' : 'device',
  );
  const [unsupported, setUnsupported] = useState(false);
  const [preset, setPreset] = useState<CloudAIProviderId | undefined>(undefined);
  const [cloudConnected, setCloudConnected] = useState(false);

  const deviceConnected = ai.provider === 'device' && !!ai.model;
  const ready = deviceConnected || cloudConnected || stage === 'later';
  useEffect(() => {
    onReadyChange(ready);
  }, [ready, onReadyChange]);

  // Telefono senza AI integrata: si passa subito alle domande.
  const onAvailability = useCallback((a: OnDeviceAvailability) => {
    const no = isDeviceUnsupported(a);
    setUnsupported(no);
    if (no) setStage((s) => (s === 'device' ? 'askApi' : s));
  }, []);

  // Ogni nuova domanda o risposta viene portata in vista.
  const scrollIntoView = useScrollIntoView();
  const stageRef = useRef<View>(null);
  useEffect(() => {
    if (stage === 'device' || stage === 'cloud') return;
    const timer = setTimeout(() => scrollIntoView(stageRef), 250);
    return () => clearTimeout(timer);
  }, [stage, scrollIntoView]);

  const answer = (yes: boolean) => {
    if (stage === 'askGoogle' && yes) setPreset('gemini');
    setStage(nextStage(stage, yes));
  };
  const restart = () => {
    setPreset(undefined);
    setStage(unsupported ? 'askApi' : 'device');
  };

  // Loghi dei servizi citati: si riconoscono a colpo d'occhio e danno fiducia.
  const logos = (ids: string[]) => (
    <View style={{ flexDirection: 'row', gap: spacing.sm }} accessible={false}>
      {ids.map((id) => (
        <BrandLogo key={id} id={id} size={36} />
      ))}
    </View>
  );
  const CLOUD_LOGOS = ['openai', 'anthropic', 'gemini'];

  const question = (title: string, hint: string, ids: string[]) => (
    <Card>
      {logos(ids)}
      <AppText variant="headline">{title}</AppText>
      <AppText variant="callout" tone="textMuted">
        {hint}
      </AppText>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Button label={t('ai.wizard.yes')} onPress={() => answer(true)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t('ai.wizard.no')} variant="secondary" onPress={() => answer(false)} />
        </View>
      </View>
    </Card>
  );

  return (
    <View style={{ gap: spacing.lg }}>
      {stage === 'device' || unsupported ? (
        <DeviceAISetup onAvailability={onAvailability} />
      ) : null}

      {stage === 'device' && !unsupported ? (
        <View style={{ alignItems: 'center', gap: spacing.xs }}>
          {logos(CLOUD_LOGOS)}
          <Button
            label={t('ai.wizard.useOnline')}
            variant="ghost"
            onPress={() => setStage('askApi')}
          />
        </View>
      ) : null}

      <View ref={stageRef} collapsable={false} style={{ gap: spacing.lg }}>
        {unsupported && stage !== 'device' ? (
          <AppText variant="callout" tone="textMuted">
            {t('ai.wizard.noDeviceAI', { engine: deviceEngineName() })}
          </AppText>
        ) : null}

        {stage === 'askApi'
          ? question(t('ai.wizard.apiTitle'), t('ai.wizard.apiHint'), CLOUD_LOGOS)
          : null}
        {stage === 'askGoogle'
          ? question(t('ai.wizard.googleTitle'), t('ai.wizard.googleHint'), ['gemini'])
          : null}

        {stage === 'later' ? (
          <Card tone="soft">
            <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
              <Icon name="checkCircle" color={colors.success} />
              <View style={{ flex: 1, gap: spacing.xs }}>
                <AppText variant="headline">{t('ai.wizard.laterTitle')}</AppText>
                <AppText variant="callout">{t('ai.wizard.laterBody')}</AppText>
              </View>
            </View>
          </Card>
        ) : null}
      </View>

      {stage === 'cloud' ? (
        <View style={{ gap: spacing.md }}>
          {preset === 'gemini' ? (
            <AppText variant="callout" tone="textMuted">
              {t('ai.wizard.geminiNote')}
            </AppText>
          ) : null}
          <CloudAISetup initialProvider={preset} onConnectedChange={setCloudConnected} />
        </View>
      ) : null}

      {stage !== 'device' && !(unsupported && stage === 'askApi') ? (
        <Button label={t('ai.wizard.restart')} variant="ghost" onPress={restart} />
      ) : null}
    </View>
  );
}
