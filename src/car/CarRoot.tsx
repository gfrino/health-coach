import CarVoice from 'car-voice';
import { useEffect, useState } from 'react';

import i18n from '@/i18n';
import { hasAccessNow } from '@/billing/accessStore';
import { bootstrapHeadless } from '@/lib/bootstrap';
import { useSettingsStore } from '@/store/settingsStore';

import { CarVoiceController } from './CarVoiceController';

/**
 * Radice React Native senza finestra, montata dalla scena CarPlay (plugins/withCarPlay.js) con
 * il nome "AlbACar". Funziona anche con il telefono bloccato e l'app mai aperta: apre il DB e le
 * impostazioni come i task in background, poi monta solo il coach vocale.
 */
export function CarRoot() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    bootstrapHeadless()
      .then(() => hasAccessNow(useSettingsStore.getState().settings.onboardingCompleted))
      .then((ok) => {
        // Prova finita senza acquisto: il coach vocale si sblocca dall'app.
        if (ok) setReady(true);
        else void CarVoice?.showMessage(i18n.t('billing.carLocked'));
      })
      .catch(() => void CarVoice?.showMessage(i18n.t('car.startError')));
  }, []);
  return ready ? <CarVoiceController /> : null;
}
