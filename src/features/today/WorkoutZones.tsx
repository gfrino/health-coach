import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AppText } from '@/components';
import type { WorkoutHeartRate } from '@/health/hrZones';
import { useTheme } from '@/theme';

/** Colori fissi delle zone (Z1 blu → Z5 rosso), leggibili su chiaro e scuro. */
export const ZONE_COLORS = ['#6FA8DC', '#5DB48A', '#E6C14A', '#E8904A', '#D9534F'] as const;

/** Barra con il tempo nelle 5 zone cardiache di un allenamento + legenda in minuti. */
export function WorkoutZones({ hr }: { hr: WorkoutHeartRate }) {
  const { t } = useTranslation();
  const { spacing, radius } = useTheme();
  const total = hr.zoneMin.reduce((a, b) => a + b, 0);
  const legend = hr.zoneMin
    .map((m, i) => (m > 0 ? t('today.hrZones.zoneMin', { zone: i + 1, min: m }) : null))
    .filter(Boolean)
    .join(' · ');
  const avg = t('today.hrZones.avgMax', { avg: hr.avgHr, max: hr.maxHr });

  return (
    <View
      style={{ gap: spacing.xs, marginBottom: spacing.xs }}
      accessible
      accessibilityLabel={`${t('today.hrZones.title')}: ${avg}${legend ? `, ${legend}` : ''}`}
    >
      {total > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            height: 6,
            borderRadius: radius.sm,
            overflow: 'hidden',
          }}
        >
          {hr.zoneMin.map((m, i) =>
            m > 0 ? <View key={i} style={{ flex: m, backgroundColor: ZONE_COLORS[i] }} /> : null,
          )}
        </View>
      ) : null}
      <AppText variant="caption" tone="textMuted">
        {legend ? `${avg} · ${legend}` : avg}
      </AppText>
    </View>
  );
}
