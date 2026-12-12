import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AIWizard } from '@/onboarding/AIWizard';
import { OnboardingStep } from '@/onboarding/OnboardingStep';
import { goToStep } from '@/onboarding/steps';

export default function AIStep() {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  return (
    <OnboardingStep
      step={1}
      title={t('ai.title')}
      subtitle={t('ai.subtitle')}
      primary={{ label: t('common.continue'), onPress: () => goToStep(2), disabled: !ready }}
      // Mai bloccati sulla chiave: l'AI si può collegare in seguito dalla scheda AI.
      secondary={ready ? undefined : { label: t('ai.wizard.skip'), onPress: () => goToStep(2) }}
    >
      <AIWizard onReadyChange={setReady} />
    </OnboardingStep>
  );
}
