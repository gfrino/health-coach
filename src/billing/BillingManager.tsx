import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useSettingsStore } from '@/store/settingsStore';

import { useBillingStore } from './billingStore';

/** Carica lo stato della prova/acquisto all'avvio e al ritorno in primo piano. */
export function BillingManager() {
  const onboarded = useSettingsStore((s) => s.settings.onboardingCompleted);
  useEffect(() => {
    const load = () => void useBillingStore.getState().init(onboarded);
    load();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') load();
    });
    return () => sub.remove();
  }, [onboarded]);
  return null;
}
