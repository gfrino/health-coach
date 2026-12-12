import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAIErrorText } from '@/ai/errorText';
import { AIError, providerMessage, toAIError, type AIErrorCode } from '@/ai/errors';
import { getApiKey, maskKey, saveApiKey } from '@/ai/keyStore';
import { extractKey, getProvider, PROVIDERS } from '@/ai/registry';
import type { ModelInfo } from '@/ai/types';
import { CLOUD_AI_PROVIDERS, type CloudAIProviderId } from '@/config/settingsSchema';
import { useSettingsStore } from '@/store/settingsStore';
import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { BrandLogo } from './BrandLogo';
import { Button } from './Button';
import { GlowBorder } from './GlowBorder';
import { Card } from './Card';
import { ChipGroup } from './ChipGroup';
import { Icon } from './Icon';
import { OptionGroup } from './OptionGroup';
import { useScrollIntoView } from './ScrollIntoView';
import { TextField } from './TextField';

const MAX_MODELS_SHOWN = 12;
const TEST_TIMEOUT_MS = 15_000;
/**
 * Errori della prova finale che non indicano una chiave sbagliata (rete, sovraccarico).
 * Gli errori sconosciuti no: una chiave senza credito passava come "collegata".
 */
const SOFT_TEST_ERRORS = new Set<AIErrorCode>(['network', 'server', 'rate_limited']);
const RETRY_DELAY_MS = 2_000;

/**
 * Android: il browser si apre e la promessa si risolve subito. Aspettiamo che l'utente torni
 * nell'app (passaggio in background e poi di nuovo attiva), con un limite di sicurezza.
 */
function waitForAppReturn(): Promise<void> {
  return new Promise((resolve) => {
    let left = false;
    const done = () => {
      sub.remove();
      clearTimeout(timer);
      resolve();
    };
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') left = true;
      else if (left) done();
    });
    const timer = setTimeout(done, 15 * 60_000);
  });
}

type Status =
  | { kind: 'idle' }
  | { kind: 'working'; what: 'models' | 'test' }
  | { kind: 'ok' }
  /** Chiave salvata, ma la prova di risposta non è riuscita per un problema temporaneo. */
  | { kind: 'unverified'; code: AIErrorCode; detail: string | null }
  | { kind: 'error'; code: AIErrorCode; detail: string | null };

/** Servizi AI online (BYOK): provider → guida → chiave → modello → test. */
export function CloudAISetup({
  onConnectedChange,
  initialProvider,
}: {
  onConnectedChange?: (connected: boolean) => void;
  /** Servizio già scelto (es. dalle domande dell'onboarding): la guida si apre subito. */
  initialProvider?: CloudAIProviderId;
}) {
  const { t } = useTranslation();
  const aiErrorText = useAIErrorText();
  const { colors, spacing } = useTheme();
  const ai = useSettingsStore((s) => s.settings.ai);
  const update = useSettingsStore((s) => s.update);

  const [provider, setProvider] = useState<CloudAIProviderId>(
    initialProvider ?? (ai.provider && ai.provider !== 'device' ? ai.provider : 'gemini'),
  );
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [model, setModel] = useState<string | null>(ai.provider === provider ? ai.model : null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  /** La guida e la chiave compaiono solo dopo aver scelto un servizio (o se è già in uso). */
  const [chosen, setChosen] = useState(
    !!initialProvider || (!!ai.provider && ai.provider !== 'device'),
  );

  // Porta in vista il passo successivo: la guida dopo la scelta, la chiave al ritorno dal browser.
  const scrollIntoView = useScrollIntoView();
  const guideRef = useRef<View>(null);
  const keyRef = useRef<View>(null);
  const [scrollRequest, setScrollRequest] = useState<{ to: 'guide' | 'key'; n: number } | null>(
    initialProvider ? { to: 'guide', n: 0 } : null,
  );
  useEffect(() => {
    if (!scrollRequest) return;
    // Dopo il rendering e il layout dei nuovi elementi.
    const timer = setTimeout(
      () => scrollIntoView(scrollRequest.to === 'guide' ? guideRef : keyRef),
      120,
    );
    return () => clearTimeout(timer);
  }, [scrollRequest, scrollIntoView]);
  const requestScroll = (to: 'guide' | 'key') =>
    setScrollRequest((r) => ({ to, n: (r?.n ?? 0) + 1 }));

  const info = PROVIDERS[provider];
  const connected = ai.provider === provider && !!ai.model && !!savedKey && status.kind !== 'error';

  useEffect(() => {
    onConnectedChange?.(connected);
  }, [connected, onConnectedChange]);

  // Carica l'eventuale chiave già salvata per il provider selezionato.
  useEffect(() => {
    let active = true;
    getApiKey(provider)
      .then((k) => active && setSavedKey(k))
      .catch(() => active && setSavedKey(null));
    return () => {
      active = false;
    };
  }, [provider]);

  const selectProvider = (id: CloudAIProviderId) => {
    setChosen(true);
    requestScroll('guide');
    if (id === provider) return;
    setProvider(id);
    setSavedKey(null);
    setModels([]);
    setKeyInput('');
    setStatus({ kind: 'idle' });
    setModel(ai.provider === id ? ai.model : null);
  };

  const activeKey = keyInput.trim() || savedKey || '';
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const verify = async (chosenModel?: string, keyOverride?: string) => {
    const key = keyOverride ?? activeKey;
    if (!key) return;
    const adapter = getProvider(provider);
    try {
      let target = chosenModel ?? model;
      if (!chosenModel) {
        setStatus({ kind: 'working', what: 'models' });
        const list = await adapter.listModels(key);
        if (!list.length) throw new AIError('model_not_found');
        setModels(list);
        if (!target || !list.some((m) => m.id === target)) target = adapter.pickDefaultModel(list);
      }
      if (!target) throw new AIError('model_not_found');
      setModel(target);
      setStatus({ kind: 'working', what: 'test' });
      // La chiave è già confermata dall'elenco dei modelli: la prova di risposta non deve bloccare.
      // Con limite di tempo; problemi di rete o lentezza del modello non impediscono il collegamento.
      const test = (m: string) =>
        Promise.race([
          adapter.testConnection(key, m),
          new Promise((_, reject) =>
            setTimeout(() => reject(new AIError('network', 'timeout')), TEST_TIMEOUT_MS),
          ),
        ]);
      // Un problema temporaneo (rete, sovraccarico) si riprova una volta; se resta, la chiave
      // si salva ma si dice chiaramente che non è stata confermata.
      let unverified: AIError | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await test(target);
          unverified = null;
          break;
        } catch (e) {
          const err = toAIError(e);
          if (!SOFT_TEST_ERRORS.has(err.code)) throw e;
          unverified = err;
          if (attempt === 0) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        }
      }
      await saveApiKey(provider, key);
      setSavedKey(key.trim());
      setKeyInput('');
      await update({ ai: { provider, model: target } });
      setStatus(
        unverified
          ? { kind: 'unverified', code: unverified.code, detail: providerMessage(unverified) }
          : { kind: 'ok' },
      );
    } catch (e) {
      const err = toAIError(e);
      setStatus({ kind: 'error', code: err.code, detail: providerMessage(err) });
    }
  };

  const busy = status.kind === 'working';

  /**
   * Legge il codice dagli appunti: dopo "Copy" sulla pagina del provider basta tornare nell'app.
   * `auto`: tentativo silenzioso al ritorno dal browser (nessun messaggio se non c'è un codice).
   */
  const pasteFromClipboard = async (auto: boolean) => {
    setPasteNotice(null);
    let text: string | null = null;
    try {
      text = (await Clipboard.hasStringAsync()) ? await Clipboard.getStringAsync() : null;
    } catch {
      text = null;
    }
    const key = extractKey(provider, text);
    if (!key) {
      // Chiave già inserita (e appunti già svuotati dall'app): nessun avviso che confonde.
      if (!auto && !activeKey) setPasteNotice(t('ai.pasteNothing', { provider: info.name }));
      return;
    }
    setKeyInput(key);
    setPasteNotice(t('ai.pasted'));
    // Il codice non resta negli appunti, dove altre app potrebbero leggerlo.
    await Clipboard.setStringAsync('').catch(() => undefined);
    await verify(undefined, key);
  };

  const openKeysPage = async () => {
    const returned = Platform.OS === 'android' ? waitForAppReturn() : null;
    await WebBrowser.openBrowserAsync(info.keysUrl);
    await returned;
    // L'utente è tornato: mostriamo il campo della chiave e, se l'ha copiata, la inseriamo noi.
    requestScroll('key');
    await pasteFromClipboard(true);
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <ChipGroup
        label={t('ai.chooseProvider')}
        // Nessuna scelta evidenziata finché l'utente non tocca un servizio.
        value={(chosen ? provider : '') as CloudAIProviderId}
        onChange={selectProvider}
        options={CLOUD_AI_PROVIDERS.map((id) => ({
          value: id,
          label: PROVIDERS[id].name,
          description: t(`ai.providers.${id}`),
          leading: <BrandLogo id={id} size={36} />,
        }))}
      />

      {chosen ? (
        <>
          <View ref={guideRef} collapsable={false}>
            <Card tone="soft">
              <AppText variant="headline">{t('ai.guideTitle', { provider: info.name })}</AppText>
              {Array.from({ length: info.guideSteps }, (_, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: spacing.sm }}>
                  <AppText variant="callout" style={{ fontWeight: '700', minWidth: 18 }}>
                    {i + 1}.
                  </AppText>
                  <AppText variant="callout" style={{ flex: 1 }}>
                    {t(`ai.guides.${provider}.${i + 1}` as 'ai.guides.anthropic.1')}
                  </AppText>
                </View>
              ))}
              {/* Primo passo: luce che gira intorno al pulsante finché non c'è un codice. */}
              <GlowBorder active={!activeKey}>
                <Button
                  // "OpenAI (ChatGPT)" → "OpenAI": il nome sulla pagina delle chiavi.
                  label={t('ai.openKeysPage', { provider: info.name.replace(/\s*\(.*\)$/, '') })}
                  // Primo passo: ben visibile finché non c'è un codice.
                  variant={activeKey ? 'secondary' : 'primary'}
                  onPress={openKeysPage}
                  accessibilityHint={info.keysUrl}
                />
              </GlowBorder>
              <AppText variant="caption" tone="textMuted">
                {t('ai.billingNote')}
              </AppText>
            </Card>
          </View>

          <View ref={keyRef} collapsable={false}>
            <TextField
              label={t('ai.apiKey')}
              value={keyInput}
              onChangeText={(v) => {
                setKeyInput(v);
                if (status.kind === 'error') setStatus({ kind: 'idle' });
              }}
              placeholder={savedKey ? maskKey(savedKey) : info.keyHint}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              textContentType="none"
              hint={savedKey ? t('ai.keySavedHint') : t('ai.keyHint')}
              error={
                status.kind === 'error'
                  ? [
                      aiErrorText(status.code, provider),
                      // Messaggio originale del provider: aiuta a capire il problema (anche da uno screenshot).
                      status.detail ? t('ai.errorDetail', { detail: status.detail }) : null,
                    ]
                      .filter(Boolean)
                      .join('\n')
                  : null
              }
            />
          </View>

          <Button
            label={t('ai.paste')}
            variant="secondary"
            onPress={() => pasteFromClipboard(false)}
            disabled={busy}
          />
          {pasteNotice ? (
            <AppText variant="caption" tone="textMuted" accessibilityLiveRegion="polite">
              {pasteNotice}
            </AppText>
          ) : null}

          <Button
            label={models.length ? t('ai.retest') : t('ai.verify')}
            onPress={() => verify()}
            disabled={!activeKey || busy}
            loading={busy}
          />
          {busy ? (
            <AppText
              variant="caption"
              tone="textMuted"
              align="center"
              accessibilityLiveRegion="polite"
            >
              {status.what === 'models' ? t('ai.loadingModels') : t('ai.testing')}
            </AppText>
          ) : null}

          {status.kind === 'unverified' ? (
            <View
              style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}
              accessibilityLiveRegion="polite"
            >
              <Icon name="warning" color={colors.warning} />
              <AppText variant="callout" style={{ flex: 1 }}>
                {[
                  t('ai.unverified', { provider: info.name }),
                  aiErrorText(status.code, provider),
                  status.detail ? t('ai.errorDetail', { detail: status.detail }) : null,
                ]
                  .filter(Boolean)
                  .join('\n')}
              </AppText>
            </View>
          ) : status.kind === 'ok' || connected ? (
            <View
              style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}
              accessibilityLiveRegion="polite"
            >
              <Icon name="checkCircle" color={colors.success} />
              <AppText tone="success" style={{ flex: 1 }}>
                {t('ai.connected', { provider: info.name, model: model ?? '' })}
              </AppText>
            </View>
          ) : null}

          {models.length > 0 && model ? (
            <OptionGroup
              label={t('ai.model')}
              value={model}
              onChange={(m) => verify(m)}
              options={[
                ...models.filter((m) => m.id === model),
                ...models.filter((m) => m.id !== model).slice(0, MAX_MODELS_SHOWN - 1),
              ].map((m) => ({ value: m.id, label: m.displayName }))}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}
