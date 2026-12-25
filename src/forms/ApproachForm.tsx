import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AppText, ChipGroup } from '@/components';
import { toggleDiet } from '@/coach/dietCombos';
import {
  MEDICAL_APPROACHES,
  NUTRITION_APPROACHES,
  type CoachConfig,
  type Diet,
} from '@/config/settingsSchema';
import { useTheme } from '@/theme';

export type Approach = Pick<CoachConfig, 'medicalApproach' | 'nutritionApproaches'>;

interface Props {
  value: Approach;
  onChange: (value: Approach) => void;
}

/** Approccio medico (uno) e nutrizionale (anche più d'uno): in Il mio profilo e nell'onboarding. */
export function ApproachForm({ value, onChange }: Props) {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  // Ultima sostituzione fatta: l'utente deve capire perché una scelta si è spenta.
  const [swap, setSwap] = useState<{ added: Diet; replaced: Diet[] } | null>(null);
  // Solo i due campi del modulo: `value` può essere l'intera configurazione del coach.
  const { medicalApproach, nutritionApproaches } = value;
  const dietLabel = (d: Diet) => t(`coachSetup.nutritionOptions.${d}`);

  const tapDiet = (tapped: Diet | 'none') => {
    const { diets, replaced } = toggleDiet(nutritionApproaches, tapped);
    setSwap(tapped !== 'none' && replaced.length ? { added: tapped, replaced } : null);
    onChange({ medicalApproach, nutritionApproaches: diets });
  };

  return (
    <View style={{ gap: spacing.xl }}>
      <ChipGroup
        label={t('coachSetup.medical')}
        value={medicalApproach}
        onChange={(v) => onChange({ medicalApproach: v, nutritionApproaches })}
        options={MEDICAL_APPROACHES.map((v) => ({
          value: v,
          label: t(`coachSetup.medicalOptions.${v}.label`),
          description: t(`coachSetup.medicalOptions.${v}.description`),
        }))}
      />
      <View style={{ gap: spacing.sm }}>
        <ChipGroup<Diet | 'none'>
          label={t('coachSetup.nutrition')}
          value={nutritionApproaches.length ? nutritionApproaches : ['none']}
          onChange={tapDiet}
          options={NUTRITION_APPROACHES.map((v) => ({
            value: v,
            label: t(`coachSetup.nutritionOptions.${v}`),
          }))}
        />
        <AppText
          variant="caption"
          tone={swap ? 'primary' : 'textMuted'}
          accessibilityLiveRegion="polite"
        >
          {swap
            ? t('coachSetup.nutritionReplaced', {
                added: dietLabel(swap.added),
                replaced: swap.replaced.map(dietLabel).join(', '),
              })
            : t('coachSetup.nutritionHint')}
        </AppText>
      </View>
    </View>
  );
}
